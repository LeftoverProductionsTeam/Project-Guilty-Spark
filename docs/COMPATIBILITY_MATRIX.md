# Runtime and operation compatibility — Continuation 42

8 November private dedicated milestone: [Windows Chupathingy v0.9.0c](CHUPATHINGY_DEDICATED_20261108.md) now installs through the existing downloader, stages verified CE banks/native content and runs an isolated private server. R184 proves two separate game clients spawning, guarded native map restart, changed-cache rejection, original-input preservation, eight scaled native window sizes and full Spark restart persistence. Ordinary multiplayer is separate from AI Apocalypse/persistent Extraction or human gameplay acceptance.

## Reusable upstream evidence and build measurements

| Capability | Comparison | Evidence |
|---|---|---|
| CE equipment and effects | Verified integrated for listed fixtures | Invader reference fetched through 20a2301. No equipment, effect or enum definition delta from 696830f. New 2048 sprite support has not been integrated. |
| Forerunner desktop path preview | Verified integrated on CE campaign 542c1d5c | Reuse display.world_tracing from port_config.c and private Vulkan rendering. See runtime_rebuild.rs for staged OpenRemix provider and notice pins. Installed 993b847c launched Forerunner edd7a52e, gameplay matched the build, one indirect bounce, 1280×720 Vulkan composite. 85.1 s, 7160 MiB combined job commit, 1121 MiB peak desktop VRAM change and 406 MiB burst. |
| Direct ray preview | Verified integrated on CE campaign f7bd0b37 | 993b847c and edd7a52e confirmed zero indirect bounces, Vulkan direct ray import and live 1280×720 frame. 91.4 s, 8876 MiB combined job commit, 1160 MiB desktop VRAM delta and 447 MiB burst. |
| Tracing in OpenXR or on AMD | Incompatible | Forerunner d3d8_bgfx.inl limits the packaged preview to NVIDIA desktop Vulkan. |
| Classic custom host rules | Missing Spark export acceptance | server_config.c describes the TOML fields. Host receipt below uses a separately prepared file. |


| Scope | Reuse and entry point | Verified boundary |
|---|---|---|
| CE equipment | Invader equipment and enum definitions, `powerups.rs` and `scenario_logic_readback.rs`. Run `node scripts/cargo.mjs --ce-authoring` for stock CE Blood Gulch and effect rows. | Five focused checks and one Invader compile passed separately. Cache b2deb56e contained six pickups. Combined command awaits its first relevant change. |
| CE effects | Invader working tags and `native_particles.rs`. Run `node scripts/test-workspace-lifecycle-native.mjs --installed ce-weather` for Beaver Creek. | Windows 4483e744, original fcbcf73a, five tags independently extracted from 7eafc5c8. The first capture hit the HUD workspace limit at 2.42 GiB. Weather now reserves 3 GiB within the existing cap. The corrected run passed D3D11 on 088bd276, frame e0aafc50, 522 s, 4415 MiB peak job commit, 510 MiB desktop VRAM change. Visual effect differences unverified. |
| Installed editor | `node scripts/test-workspace-lifecycle-native.mjs --installed pickup-layout` uses the embedded application and isolated library. | 4483e744 passed the underlying layout and pickup cases together in 15.5 s, 3767 MiB peak commit, 127 MiB desktop VRAM delta. |
| Forerunner | Private Windows 56a3a96e65, CE Blood Gulch, host-only `gametypes/private50.toml`, selector `file:private50`. | Forerunner reported both peers playing Oddball to 50 at tick 480. No Spark export or recipient installation established. |

Cargo retains registry sources in `.toolchain/cargo`. Each guarded job owns a fresh target. Both wrappers default incremental compilation off and no sccache executable was found. Group tests within one invocation. The separate core jobs took 64 and 81 s. Windows 4483e744 used one Build Latest invocation across three commits, 487 s release and 527 s total, 3701 MiB peak commit. Sampled private peaks were 3665 MiB compile and 1059 MiB link. A constrained full build remains unmeasured. Windows 993b847c grouped preview, host export, imported-map play and asset controls. Release took 491 s, 528 s total, 3680 MiB peak commit. The disposable target and other generated output peaked at 2,171,591,379 logical bytes and cleanup completed. Persistent build artifacts consume zero bytes by policy. Cargo registry archives measured 100,129,087 bytes across 508 required dependency downloads. No new compiler cache. Two batches do not establish a sustained cadence reduction.

Use `node scripts/test-workspace-lifecycle-native.mjs --installed ce-path` or `ce-ray` for a changed preview. Use the existing private player, H1A kit and Invader, and the reviewed authored CE source bce7a0a3. Its 3,681 extracted tags differ from the historical stock recovery input. Do not apply stock corrections to this donor. Require the mode-specific Vulkan import, map identity, bounce count and HUD composite before crediting traced gameplay.

## Game and runtime acceptance

Each column records the demonstrated scope. A dash means no verified Spark workflow here. A compiled cache edit and an authored source build have different evidence. Project Ark conversions remain separate from original native maps.

| Game | Discovery | Inspection | Extraction | Native edits | New source | Compile | Runtime load | Live editing | Multiplayer |
|---|---|---|---|---|---|---|---|---|---|
| Halo CE, Custom Edition | Map and runtime | Cache and tags | Invader, supported sources | Placement, working tags, [particle effects](CREATOR_HANDOFF.md#edit-effect-timing-and-particles) and [projectile impacts](CREATOR_HANDOFF.md#change-projectile-impacts) | Workshop rooms | H1A structure and Invader CE609 | [Arched tunnel](BSP_WORKSHOP.md#join-rooms-with-an-arch) | Selected operations by adapter | [Private server](CHUPATHINGY_DEDICATED_20261108.md) |
| MCC Halo 1 | Map and runtime | Cache and tags | Selected dependencies | Scenario and native source | Workshop and campaign | H1A | [Revised campaign](CREATOR_HANDOFF.md#play-changes-during-a-private-match) | Revision restart verified separately | [Two local peers](CREATOR_HANDOFF.md#workshop-lighting-and-revised-exports--windows-latest-4cd45cc9) |
| Halo 2 Xbox | Map and disc | Spark and Forerunner | Standalone map from ISO | [Lockout copy](CREATOR_HANDOFF.md#check-a-halo-2-copy) | — | — | — | — | — |
| Halo 2 MCC | Local map | Spark and Forerunner | — | [Lockout copy](CREATOR_HANDOFF.md#check-a-halo-2-copy) | — | — | — | — | — |
| Stubbs PC | Local map | Spark | — | [Plaza copy](CREATOR_HANDOFF.md#halo-2-and-stubbs) | — | — | — | — | — |
| Halo 3 MCC | 38 level files | Directory probe only¹ | — | — | — | — | — | — | — |
| ODST MCC | 11 level files | Directory probe only¹ | — | — | — | — | — | — | — |
| Reach MCC | 42 level files | Directory probe only¹ | — | — | — | — | — | — | — |
| Halo 3, ODST and Reach Xbox 360 | — | — | — | — | — | — | — | — | — |
| Shadowrun prototype | — | — | — | — | — | — | — | — | — |

¹ A separate read-only check found scenario entries in 91 installed MCC maps and six shared resource containers. The [new picker and reader](CREATOR_HANDOFF.md#browse-installed-mcc-levels) await desktop acceptance. Layout references from Reclaimer at 36224d7a include [Halo 3](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Blam/MccHalo3/CacheFileU6.cs) and [Reach](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Blam/MccHaloReach/CacheFileU8.cs). No upstream code or game assets were bundled.

Windows Spark 7e8d12b3 reads the optional game_runtimes list from the Forerunner capability contract. The reviewed build 70abaafa provides Halo 2 inspection only. Stubbs experimental pack discovery alone cannot establish loading or live editing. ChupathingyCE and Project Ark do not inherit Forerunner results.

## Desktop and native tool requirements

| Status | Workflow | Requirement |
| --- | --- | --- |
| Spark native | Open and inspect supported caches, project save and recovery, supported tag/asset previews, unchanged CE609 validation and export | Own the source map and any edition-matched resource banks needed for appearance/audio. CE validation checks embedded cache bytes. |
| Redistributable | Embedded frontend, native core and bundled SQLite | Supplied inside Spark. Windows requires Microsoft WebView2. Linux requires the configured WebKitGTK/display dependencies. macOS uses the system WebKit. |
| Optional specialist integration | Native Invader source extraction and builds, H1A Tool workflows, public tool downloads, external Blender/Baboon/Invader Qt editing, and game launch | Connect a compatible tool or game for the routes that use it. The editing kit, game and community executables are separate installations. |
| Still tool-dependent | MCC13 unchanged cache validation, edited CE/MCC direct cache copies, portable semantic rebuilding, and native compile, light-bake and full collision workflows | The reviewed Invader and matching compiler checks stay in place. Standalone rebuild parity is open. |
| Still unverified | Windows clean-machine/upgrade/repair, Linux AppImage/DEB startup and broader desktop authoring, macOS Apple Silicon DMG, and complete original Mac Halo recovery/edit/export | An isolated Windows profile does not qualify as a clean machine. PC/Mac/HaloMD cache inspection does not identify original platform provenance or prove native Mac conversion and gameplay. |

Tool behavior was checked against the local Invader source at `696830ff80af227e84e7237c2ef26eb2301ed110`. Spark uses its existing Rust cache reader and CRC library for CE609. Invader remains an external GPL-3.0-only tool.

Spark 3eaa1e9a passed first-run setup without specialist tools in Windows desktop e9429c34. Linux desktop 7d8c6f61 opened the native WebKit window under Ubuntu WSL with software rendering. Both opened stock CE Blood Gulch 81764a45 and validated a byte-identical copy. The core also rejected a corrupted cache on both platforms. Four focused UI regressions and fourteen package-pipeline unit checks passed. These checks leave install, broad recovery and package acceptance open.

## Current MegaWorld and regional playtest scope

| Workflow | Verified status | Remaining gate |
| --- | --- | --- |
| Forerunner Latest MCC13 ground Extraction | Installed Win64 `2757225e` with released map `fcfe9d44`; normal-menu gameplay and ground banking accepted | Compact terrain and the full regional pool package remain separate |
| Compact Ice Fields and Carousel `b5178c77 / 4a7f6920` | Private Win64 `2beae96a` normal-menu load. Matched Ice Fields view at BSP 11 recovered opaque walls. Continuous normal-input foot round trip passed via the new Carousel ramp | Wider visuals, Warthog round trip and final pooled cache |
| Spark Construction route handles and in-place MCC13 connector edits | Browser workflow exercises drag, Preview, Apply, Save and Undo; inherited connector selection and Save/Undo passed separately in source `598fcd59` | Desktop reopen, actual native bake and runtime traversal require workflow acceptance. In-place entrance repair remains separate |
| Forerunner `playtest.regional_transition_log.v1` | Advertised on private Win64 `2beae96a`. Spark source `0751058f` adds BSP inspector review. The native reader matched six recorded transfers against `b5178c77`. The inspector passed a browser test with mocked desktop IPC | Desktop dialog acceptance and Spark Latest delivery remain open. The log has no cache digest and adds no receipt requirement |

See the [active checkpoint](ACTIVE_TASK.md) for exact artifacts. The existing Forerunner Spark integration contract defines the runtime diagnostic fields.

## Curved Warthog attachments

| Source and output | Implemented and desktop-tested | Remaining game checks |
| --- | --- | --- |
| Owned MCC13 multiplayer source → separate MCC13 cache | Spark 62fe560c built the saved road-plow curve, paint and reviewed mount from the Windows Build button using H1A Tool, Invader and Blender. Native dependency, collision and CRC readback passed. Spark reopened cache `61f8d17bdb771f31e9c5ba6ae320aaa29d5170e881db250560a85cb86f60fbda` | Driving and blade contact on this exact output. V-plow collision and Monitor patrol are separate open work |

Spark fb126341 launches the verified vehicle build in a private Forerunner deaca69b process. Windows desktop verified matching staged MCC13 cache 6bdd465d8038ad35919d96563c28649a7205e885f104fab3b8da2cd4feac327a and cleanup after Stop. Use Open private vehicle test, then Zombies → Host Zombie Apocalypse → spark_vehicle_playtest. The live native chooser listed staged cache `61f8d17bdb771f31e9c5ba6ae320aaa29d5170e881db250560a85cb86f60fbda` as Spark Vehicle Playtest [MCC]. A Windows firewall prompt interrupted Host before map load. Source `a1385731` points to the local-only Play Solo menu and keeps Stop available after edits. Spark 42c19e04 passed Windows editing, native attachment compilation, exact placement-rule readback and private launch with cache 8a2c2c227b0a6b8e4d1b80f046fd0c645e47b7aed4a87cd27f2c866b90758f55. Use Tag editor → Scenario → Multiplayer vehicle placement to edit the saved flags in the same build. Forerunner source abd766ffb selects the authored roster for MCC Survival. The deaca69b executable contains that path’s diagnostic message. Solo map load, driving and blade contact on the current cache remain open.

Spark Latest `4f28d8f8` (executable `bf4c156e7574adea22d9dd155b9dd14e04d7211776d1992119c028e82cb97a70`) verified the Box plow in the Windows app through paint, Undo/Redo, Save, restart and the normal Build button. On exact Zombie Apocalypse source `126491917a68c50e14a9465a8b066c40f56a9cd3eb933b66f5ee188f36ebedb1`, saved project `8afc8daa70fe4245c302261e493d7f9e73340c194218a460542d0c4406bf8de3` and paint `800ff74c74aa0a3979da2c1528f482b85d127aa89a28c5726f14b69fbd481eaf` built and reopened separate MCC13 cache `09b8f748629956099d7e6c0b55845f62c6d70ce6ce758e8236b910a2e011f140`. The native hull had 97 surfaces, no collision warnings and no CRC mismatch. The disposable test cache was retired. A game load and driving test remain open for the Box plow.

Open Asset Workshop → Shape & Paint → Plow blade and choose Road plow or Box plow. Adjust Blade curl and Wing sweep, then paint. Under Review Warthog mount, choose the vehicle and use Fit to Warthog. Apply and save, then use Build & playtest → Build vehicle attachment.

## November 7 — source-native asset transfer acceptance

| Exact source → destination | Asset / required native closure | Proven endpoint | Remaining gate |
| --- | --- | --- | --- |
| Gearbox CE609 Blood Gulch → distinct MCC13 QuickForge source | Scenery boulder;5 native tags including model, shader, bitmap and collision | Actual preview/pointer/transform/copy/Undo/Save/process restart; H1A Tool build; independent recursive extraction, palette, both coordinates and CRC | Retail MCC loading, physical collision/game interaction and exact shader parity |
| Gearbox CE609 Sidewinder → separate imported MCC13 World source | Warthog;285 tags including physics, animation, effects, weapons, shaders and sounds | Same real UI/native/restart checks;284 independently resolvable dependencies and two vehicle placements | Actual vehicle driving, animation/audio/game fidelity and multiplayer |
| Existing MCC13 → MCC13 native source | C63/C70/R24 machine/property/Logic workflows | Prior native editor/compiler evidence retained separately | New cross-edition and independent GUI/game acceptance are not inferred |
| PC7, Demo/Mac6/7, Xbox5, HaloMD, OpenCE/Faber/Chupathingy sources → selected native target | Source-specific readers and applicable external extraction/rebuild routes | Existing scoped reading/preview/recovery evidence only; no new blanket conversion pass | Each source/target/class needs its own native artifact and game checks |

Source identity and original resource hashes authorize decoding. Selecting a hosting engine cannot reinterpret the donor. A community engine directory may contain several actual cache formats; the cache and its resources determine the import route. Local native import is separate from shared SparkLink publication. See [creator acceptance](CREATOR_WORKFLOWS_20261107.md).

## C61 scope — November 3, 2026

The native build-history projection preserves source identity and adds no runtime adapter or gameplay permission. Home uses existing neutral inspection lights; 16 real native character/runtime-selection checks preserve exact source/material/variant identity and saved choices. A compatible linked campaign source may supply a character absent from the selected runtime. Full map/asset rendering parity remains separately gated.

New OpenCE no-allies player-input trials load a native cache, observe hostile fire/player defeat/cleanup and a real client rejoin. The round is not won, client round globals do not follow the host, and full lifecycle/vehicle/score/rejoin parity remains unaccepted. CE/MCC/Chupathingy AI and non-MCC live-write findings do not change. [Exact C61 matrix/evidence](CONTINUATION_61_WORKFLOW_NATIVE.md), [receipt](fixtures/c61-workflow-native.json).


## C60 scope clarification — November 3, 2026

C60 repairs ordered library refresh and reuses existing source-resource/window owners. It adds **no new runtime format, game adapter, AI replication claim or conversion guarantee**. Fresh native checks retain exact source identities, complete renderer counters, shared BSP native compilation, window/Undo recovery and session rollover. C49 Windows payload/startup acceptance is separate from current-source features; Linux/macOS remain unverified. [Current maintenance evidence and blockers](CONTINUATION_60_RELEASE_MAINTENANCE.md).


C52 repairs **native CE 609 indexed bitmap bodies**, including source render/model/material previews, lightmaps, detail and reflection assignments. This is independently validated against installed CE Blood Gulch and its original resource pack. Native source origin and geometry/model/tag readback are repeated across all four primary runtimes; actual Chupathingy Xbox a10 image/cube/sound decoding is repeated without new allowlists. New two-process stock OpenCE campaign trials establish join and partial actor controls, **not** complete combat/lifecycle, reconnect or cross-computer acceptance. [Exact C52 matrix and gates](CONTINUATION_52_ENGINEERING.md) · [Pinned engine source](ENGINE_SOURCE_ATLAS.md). Historical evidence below retains its original scope/date.

C51's current [four-runtime resource/workflow and twelve-flagship matrix](C51_RUNTIME_AND_FLAGSHIPS.md) separates installation, source rendering, native editing/builds, live writes and game/AI acceptance. The installed Chupathingy Xbox a10's render geometry, 425 requested images, 17 cubes and three audio previews are reverified. This supported C50 reader path supersedes older Xbox-preview exclusions below. Full asset-class and engine parity remain open. Native Firefight controller tests and commanded original-carrier exits do not complete automatic Zombie spawning, human Firefight combat or shared-AI parity. Historical format-specific evidence and limits below remain preserved.

C42 adds a [bounded shared external-tool route](C42_SHARED_EXTERNAL_EDITING.md): three real Windows processes keep editing while a private Invader native tag save is reviewed and proposed, then compiled through H1A Tool. The genuine C37 human-saved Baboon tag also passes native-equivalent serialization review without replacing its raw bytes. Scope remains pistol bounding radius and admitted scenery publications. Arbitrary tools/formats, multi-computer acceptance and game-peer replication remain open. Original C35–C39 source and separate complete-file reconciliation/build guards remain intact.

| C41 operation | Verified implementation boundary | Required separate acceptance |
| --- | --- | --- |
| Direct cache copy | Reviewed MCC13 scalars/placements; additionally embedded CE609 scenery Bounding radius targeting CE/Chupathingy. Pinned Invader CRC/info, full-byte footprint, semantic reopen and retained exact source resource pins. R277 replaces two imports, compiles, independently reads0.75 and loads the rebuilt CE cache in private Chupathingy | This is not format conversion. Other CE fields/classes, references, arrays and BSP edits need native source rebuilding; direct-copy-specific game behavior, human/peer and other-edition acceptance remain separate. [Exact evidence](NATIVE_SOURCE_TAG_EDIT_20261108.md) |
| Native source | Existing compatible MCC extraction/Tool, accepted working-tag revisions and reviewed QuickForge targets; native integrity/dependencies retained | Specific asset/scenario/game behavior; unsupported source imports |
| Visual editing | Same Project/TagFields in class tree and drawer; actual source-placement transforms can publish through direct routing | New imported-cache arrays/models and arbitrary custom native import |
| Live position plan | Explicit existing-object bindings, exact reviewed MCC session/map, ten-second expiry, before/readback journal | Fresh game presentation, collision relinking and peer agreement; persistent save separate |
| SparkLink | Authenticated QuickForge source service, bounded native pistol-field/scenery publication, external native-tool review and frozen owner builds across three processes | General native schemas/binary imports, separate-computer tests and game-peer replication |

[C41 evidence and workflow](CONTINUATION_41_ENGINEERING.md). A route's validation is not blanket runtime/game compatibility.

C40 strengthens native-save detection and semantic acceptance without adding a game transport. Its optional OpenCE Mantle companion route is specifically Windows Custom Edition PC cache 609, with separate runtime/cache checks and no map arguments. Actual Mantle startup/save acceptance remains unverified; it is not an MCC/Xbox/Demo/retail/HaloMD integration. [Exact evidence and remaining runtime limits](CONTINUATION_40_ENGINEERING.md).

C39 adds shared QuickForge Level A source sessions over private TLS, including the separately tested bounded pistol-field/scenery-publication workflow. This does not change any Level B native engine or Level C game-peer acceptance gate. [Native-content acceptance](C39_NATIVE_CONTENT_ACCEPTANCE.md) and [original source scope](CONTINUATION_39_ENGINEERING.md).

C38 shares the tool catalog across the backend/frontend and adds pinned MCC H1 native dependency checks, isolated radius edits, narrowly reviewed lens repair and recoverable source revisions. These are native-source operations, not new game/network adapters. [C38 evidence and limits](CONTINUATION_38_ENGINEERING.md).

C37 adds source-bound Baboon 0.3.2/HCEEK handoff, pinned Invader structure checks, conflict-aware revisions and recovery. Exact tested scope and limits are in [C37](CONTINUATION_37_ENGINEERING.md). Legacy caches are not direct Baboon inputs.


C36 continues C35 R12 with [Portability Lab/native preservation](NATIVE_PORTABILITY.md), exact source/target findings, native compiler input inventories and scoped semantic comparisons. A new Warthog Xbox descriptor preserves its separate identity without claiming an executable or cross-play adapter. Protected Chupathingy invitations now reach only that runtime's own password prompt. [Current implementation and acceptance](CONTINUATION_36_ENGINEERING.md); [community protocol boundaries](research/C36_COMMUNITY_INTEROPERABILITY.md).

C35 r11/r12 rendering, consolidated header/window controls, tag-class browsing, all-main-track sound imports and automatic MCC classic ADPCM resources remain included. The older r10 header-hide/Focus design below is historical and superseded by one fullscreen mode with visible map tabs and tools. CELT music/dialogue and full engine parity remain open.

C36 also records [actual private native community trials](C36_COMMUNITY_NATIVE_TESTS.md) over unchanged Xbox data: OpenCE/OpenCE, Chupathingy/Chupathingy and OpenCE-host/Chupathingy-client simulated; Chupathingy-host/OpenCE-client was version-refused. Exact sampled state/phase/inventory differences remain visible. This does not relax the authenticated-content/version requirement in the public listing gate, establish Spark's complete join flow or imply MCC/browser/stock-Xbox cross-play.

This updates the same cumulative record; frozen C32/C33 releases remain historical evidence. A descriptor, cache header, preview, compiler result, upstream feature or advertised cap does not establish gameplay.

Existing [`runtime.rs`](../crates/spark-core/src/runtime.rs) workflows and all ten `RuntimeId` variants remain. [`runtime_adapters.rs`](../crates/spark-core/src/runtime_adapters.rs) independently reports family, edition, platform, distribution, architecture, extensions, executable/module fingerprint, resources, toolchain, protocol and session. Per-profile `adapterVersion` is independent of `schemaVersion`; research-only descriptors have version zero. Game and tool architectures are separate: the inspected official H1A tools are x86 while the reviewed MCC game adapter is x64. A shared cache version does not make those identities interchangeable.

Evidence is **unknown**, **unsupported**, **upstream-declared**, **implemented**, **locally tested** or **multiplayer-tested** for a named operation. Source tests, native UI, compilation, engine load, gameplay, peers and scale remain distinct. Dock availability is **Ready**, **Running**, **Set up**, **Update needed** or **Not available for this version**; readiness never replaces native preflight.

Latest C35 r10 adds source-bound object-tag drawers, cross-map library previews, managed OBJ/WAV/OGG imports and automatic editor ambience with per-map mute/volume. It replaces the Window launcher with a thin collapsible top bar and tighter native fullscreen controls ([scoped evidence](C35_VIEWPORT_WORKFLOW.md)). Imported-cache new/replaced instances remain previews and are refused by the game-build guards. Full engine acoustics remain separate.

C35 r9 adds native rebuilt BSP audio selections and repairs nonmodal drawer/window controls ([scoped evidence](C35_BSP_AUDIO.md)). Compiled bindings and native window state are separate from actual game acoustics.

## Files, builders and tools

| Exact target | Inspect / edit / extract | Convert / build / launch | Evidence and next gate |
|---|---|---|---|
| Windows Steam MCC Halo 1 | Steam discovery; bounded v13 cache/index/BSP/model/bitmap/audio paths and supported typed fields; exact resources required | Known source-profile recovery and native H1A Tool builds; official launcher and compatible Sapien/Guerilla/Tool/Standalone paths are separate | Selected compiler/native/game evidence below. Complete parity and converted-map retail loading remain open. New World object placements remain build-blocked |
| MCC Microsoft Store / Linux Proton | Explicit independent descriptors; bounded file inspection is separate from executable integration | No accepted Store/Proton-specific build/live adapter; Steam offsets are not reused | Unknown exact profiles retain inspection/setup; need distribution/platform-specific fingerprint, tool and resource evidence |
| Official H1A-EK Standalone | Compatible loose editable SDK/source tags | Native compilation/loading; Yoyorast V1 animation and camera/HUD/input scripts executed with actor input enabled | Narrow local SDK acceptance. Human acting/OBS capture, retail packaging/loading and multiplayer remain separate |
| Halo PC retail / Custom Edition | Explicit registrations; bounded supported v7/v609 fields and classic resources | Source export/build preparation and explicit registered executable launch; matching HEK needed | No blanket game/extension/network acceptance from registration or cache support; test the exact patch/content |
| PC Trial / Mac Demo | Bounded v6 preservation/inspection; provenance/resources matter | No accepted universal trial/Mac target export/game workflow | Actual target output/hardware test remains open |
| Mac retail / HaloMD / Intel / PowerPC G4/G5 | Explicit preservation/architecture targets; v7 alone cannot identify retail/Mac/HaloMD provenance | No general PowerPC/Intel converter or accepted G4/G5 build; no native PowerPC full-editor claim | Exact patch/resources/architecture and actual hardware acceptance required; goals remain retained |
| Original Xbox-derived content | Bounded v5 inspection where supported | No generic executable/console conversion or automatic emulation launcher | Source preservation only; community base-data requirements are separate |
| ChupathingyCE `c5a07c6…` | Explicit registration, inventory and content probe | Upstream needs owned Xbox base maps; optional CE content needs matching CE bitmaps/sounds/loc resources. MCC v13 ownership alone is insufficient | Read-only registration/content/listing paths implemented; no accepted Spark engine startup or game session in this pass |
| OpenCE `f2597b7…` | Separate registration/provider identity | Upstream owned Xbox `.iso`/`.xiso` base-data path; PC maps are not base data; optional CE content separate | No MCC-only startup/build/join acceptance; do not alias OpenCE to Chupathingy |
| Experimental Remix `f9ef816…` | Separate experimental descriptor and content probe | Upstream experimental MCC loading is a research lead; Xbox XISO still recommended | No Spark native adapter/startup acceptance. Fork-specific solo-only warning overrides inherited multiplayer text |
| CE + Chimera / OpenSauce / Balltze / SAPP / Mimic; dedicated builds | Separate extension/build research profiles | Each needs pinned implementation/license/API/content/tool/protocol evidence | A CE extension is not an MCC plugin; CE cache compatibility is not executable wire compatibility |
| Halo 2 / 3 / ODST / Reach / 4 / Infinite | Explicit future engine-family profiles | No H1 layouts/offsets/converter applied; see the game-specific acceptance table above | Unknown/unsupported operations remain unavailable while safe setup/research continues |

The owned MCC probe examined **203 files / 212 directory entries**, read **2,667,446 bytes**, and found **30 valid v13 index candidates, four resource headers, 31 imeta, three ipak, 14 FSB and 33 shader files**. These are bounded observations, not full-file hashes, completeness, native decoding/parity, startup or wire proof. See [content research, exact pins and prerequisites](research/C34_MCC_CONTENT.md).

Native Sapien/Guerilla working tags have a separate explicit build path in [`working_tags.rs`](../crates/spark-core/src/working_tags.rs). It stages current job-owned edits without regeneration, verifies native parent/cache/tool provenance and concurrent changes, copies bounded owned HSC sources, preserves scenario type/scripts, and writes a fresh result with hashed inventory sidecars. **Actual H1A room compilation preserved a real edited player-start position** into a v13 cache; all 11,544 original tags and the parent cache remained unchanged. Eleven pure failure/provenance/script tests also passed. Campaign/UI working-tag compilation and game loading remain separate gates ([native evidence](research/C34_WORKING_TAGS.md)). Regenerated project source and current working tags remain explicit actions; external edits do not silently rewrite QuickForge brushes.

UI scenario type 2 does not enable generic Standalone **Test Scene** startup: its correct native menu context has not been accepted. Tag editing and compatible source builds remain independent. Unknown scenario types require inspection before scene launch.

The on-demand [dependency guide](research/C34_DEPENDENCIES.md), under **Settings → Dependencies & setup**, passed actual final native tab/checks and official-page/executable/hash preview QA, with unconfirmed execution refused. The report kept H1A x86 independent from Steam/Invader x64, and retained unverified Invader/missing editable-tag states. Four core planner, four native PE/review/lifecycle and three frontend merge/context tests passed. Existing choices are remembered and narrow-merged into authored maps. Actual installed-folder picker, Steam/browser handoff, installation and game acceptance remain open; fixed app 1532190 installation is offered only for an applicable missing kit and reviewed 90-second window-bound ticket.

Current companion/editor workflows have distinct evidence:

| Workflow | Implemented and verified | Remaining acceptance |
|---|---|---|
| Direct map download/import | Native direct HTTPS port 443 `.map`/`.zip`, public-address pinning and redirect admission, 768 MiB stream cap, progress/cancellation, original SHA/receipt and atomic no-overwrite preservation. Eight native synthetic HTTP/storage/import tests, two widget tests and one whole-app dirty-draft/multimap Tags-action regression passed | Owner-selected public data link and actual native UI acceptance. Catalog links remain external browsing; Convert opens the existing exact-source/target compatibility workflow, not a universal CE→MCC converter. No executable install/launch or target-game proof ([details](research/C34_MAP_DOWNLOADS.md)) |
| External HMT/map save refresh | Final actual native QA changed an audited float in an 88 MB private cache copy, automatically opened its preserved revision and read back the value; old preserved SHA `85d2390b…` remained unchanged, new SHA `85a30bd8…`. Eight core, ten frontend/controller, four reducer/view-session and whole-app clean/conflict tests also passed | Actual HMT/Eschaton executable saves, native dirty/failed-save cases and measured latency. Two-second metadata polling plus two-second stability is not guaranteed two-second OS-to-frame latency. Loose SDK tags still require compilation ([details](research/C34_EXTERNAL_MAP_SYNC.md)) |
| Authored tunnel visibility zones | Shared World/VisibilityZones/BspAssembly inspector, saved per-map constrained 3D handles and undo; planning boxes remain editor-only. Actual H1A Tool fixture readback: 0→2 portal planes, 1→3 clusters, PVS 4→12 bytes, no warnings/errors. 27 focused BSP and ten frontend tests plus actual browser 3D-drag/persistence regression passed | Owned connected-map topology, native rendering/frame pacing, walk/drive traversal and separated multiplayer clients. No live BSP writes or independent region residency ([details](research/C34_VISIBILITY_ZONES.md)) |

Final C34 native desktop QA passed on rebuilt Windows EXE SHA-256 **`3c6d00009a9e50ea0f0700fb01d0efece38a7462ce4355bf5f92593493c29bee`**, using a fresh isolated core-seeded library. [The metadata-only native receipt](fixtures/continuation34-native-ui-verification.json) records three actual x86 H1A source/tool previews with independently matched hashes and refused unconfirmed launches, Dependencies Settings/checks/page preview, real provider/content reads, foreign-MCC refusal and the private-file revision/readback above. The initial slash/backslash scenario receipt failure was retained, corrected with validated normalized identity comparison and accepted on this final rebuilt retest. No game, SDK tool or installer was launched; no game memory was touched and the original library/source hashes stayed unchanged. Actual tool launches, installed-folder picker/installation, external-editor execution and gameplay remain separate gates. Hosted Windows CI awaits the owner's push.

The full suite passed **393 Rust tests / five explicit opt-ins ignored**, **128 Vitest**, **47 Playwright**, **59 offline checks**, TypeScript and desktop Vite/Rust/NSIS builds. These current C34 results and artifact identities are in [the engineering report](CONTINUATION_34_ENGINEERING.md); earlier C33 native evidence remains historical and scoped.

## Live and gameplay operations

The sole live profile is **Windows x64 Steam MCC Halo 1 `1.3528.0.0`** with both exact SHA-256 values:

- MCC EXE: `be70d6dcd1a884f10ceb342a7a2dcb35ee0fa43181b66a1d19c3d830e9834691`
- `halo1.dll`: `0a12dc561780f449d3f4d0df10bb8d3bc7be7840a5beb2b236f672eb6cd42e6c`

A Steam build number/launcher identity or selected launch option is insufficient. Revalidate the actual process, suitable private anti-cheat-disabled mod session, map identity and generation; writes also require explicit consent and native operation preconditions. Never restore old bytes into a changed generation. The registry is informational, not a write permit.

| Operation | Exact retained evidence | Remaining gate |
|---|---|---|
| Existing object inspect/move/restore | Actual local MCC Blood Gulch readback and move/restore | Other cases/failure behavior and peers separate |
| Live-session cleanup/reconnect | Verified-target restore vs obsolete-record retirement, connection IDs for cleanup/object edits, pending-cleanup write gate and stale live history/binding reset. Windows child-process lifecycle, native idle API and browser contracts passed ([r6 evidence](C35_LIVE_SESSION_RECOVERY.md)) | New full MCC transition/recovery acceptance, identical-identity reloads and engine-owned write timing remain open |
| Experimental thread release | All nine existing pause sites acknowledge release results; retained owned handles retry before data cleanup; foreign counts are preserved. Actual owned Windows child and browser checks passed ([r8 evidence](C35_THREAD_RELEASE.md)) | New MCC acceptance, engine-owned timing, elapsed pause limits, durable cross-process/abnormal-exit recovery remain open |
| Item/vehicle uniform scale | Owner confirmed corrected 2× Warthog tires and driving after physics/suspension coupling | Smaller scales, other vehicles, collision/handling and peers open |
| Shift sprint | Native 1.5× trial measured and owner-confirmed; configurable default then raised to 1.75× | New default and proportional running animation unaccepted |
| Editable shoulder view / quick toggle | Native track/weapon flags toggle and exact restore; dedicated button/saved default F6 shortcut | **Owner-reported shots left of reticle remain open**; physical key, near/far aim, walls/weapon/respawn/vehicle acceptance pending |
| Dual wield / player sword / lunge | Presets/router plus isolated two-trigger/two-magazine paired source transaction with real model/graph requirements, original hashes, finite origins, readback and rollback; ten source tests. Stock SDK sword lacks player FP model/animations and firing triggers | No actual paired assets/cache or native independent presentation/recoil/HUD/input/manual offhand reload/inventory/peer acceptance. Left-click left/right-click right firing, player sword and authoritative lunge damage remain unimplemented/unaccepted ([source boundary](research/C34_DUAL_WIELD_ENGINE.md)) |
| Custom power-ups | Six template effects/tags/placements compiled and verified natively | Actual pickup/effect/duration/respawn/model/sound pending |
| Arbitrary live spawn/delete/rotation | No validated general engine allocator/call adapter | Unavailable until ownership/generation/failure and game tests exist |
| Live BSP/tunnels | Offline derived connected-world compiler path | No live collision/visibility/resource relinking or peer transition adapter |
| Game-peer live edits / AI | Source collaboration is separate evidence | No accepted authoritative game-side edit/AI replication |
| Campaign tag duplication | Native A10 tag-copy/single-owner redirect retained original scripts; campaign/UI index/CRC checks passed | Mission/UI engine load pending. Arbitrary extra scenario object writer remains build-blocked |
| Rendering/audio | Selected real materials/lightmaps/models/decals; source decode and spatial editor rehearsal/linked segments; optional saved Ambient/Map start mix in native Director WebM takes ([r5 evidence](C35_DIRECTOR_AUDIO.md)); source main-track intro/loop/end and flagged fades with independently matched real recorded waveforms ([r7 evidence](C35_LOOPING_AUDIO.md)) | Complete shaders/effects/environment, native sound events/acoustics and alternate/detail/script/loop parity remain open |

Native compilation/readback does not prove runtime safety. [The current write-transport source audit](research/C34_LIVE_WRITE_AUDIT.md) records remaining normal broad suspension and no elapsed pause deadline. R8 separately repairs normal/error resume acknowledgement and retained-handle retry; engine-owned timing and abnormal-exit recovery remain open. The disabled-controller mutex polling was separately corrected/tested without new memory writes or native gameplay acceptance; no measured performance gain is claimed. See [live restrictions](LIVE_ADAPTER.md), [native gameplay/audio](NATIVE_GAMEPLAY_AND_AUDIO.md) and [Reclamation](RECLAMATION_AND_WORKFLOW_POLISH.md).

## Discovery, game sessions, AI and scale

| Path | Implemented/evidenced | Not accepted |
|---|---|---|
| Chupathingy/OpenCE Delta List | Earlier focused read-only HTTP 200 on 2026-10-28: 47 advertisements / 30,986 bytes. Final native QA displayed the provider and parsed **51 with zero rejected**, retaining token redaction/wrong-runtime refusal. Bounded refresh/staleness/deduplication, unified All/OpenCE/Chupathingy/web-advertised filters and selected-server typed preflight/handoff exist | Actual game join/host, real wire/content handshake, exhaustive per-filter/client handoff UX, server lifecycle/admin/rollback and two-client gameplay. Official web/version/site-JS endpoints returned HTML fallback, so deployed browser compatibility is unverified |
| Strict invitations | Original `invitations.rs`, native child and InvitationJoin UI accept typed community 64-hex, MCC Steam app 976730 lobby and fixed-origin official OpenCE web routes. Reviewed 90-second window-bound handoffs pin/recheck executable and community data/custom-map roots; core parser/routing, whole-app refusal and final actual native foreign-MCC invitation refusal passed | No actual invitation was launched by final QA. Connection, lobby membership, negotiated content/protocol and browser assets remain unobserved. A client/URI handoff does not implement an MCC packet, authority or simulation bridge |
| Steam MCC Halo 1 | Official private campaign/custom-game routes, strict own-Steam-lobby handoff and operation-specific local adapter | No inferred foreign community listing/protocol; arbitrary MP AI bridge and authored two-client acceptance absent. Official campaign co-op is distinct |
| Classic PC/CE/extensions | Target-specific source server configuration/guides | No accepted general server admin/provider or generalized AI sync; each extension needs actual implementation and tests |
| Spark LAN/VPN / optional App480 bridge | Source-editing sessions, per-editor undo; development bridge loopback | Not game simulation or AI synchronization; no real Steam two-account remote acceptance |
| Private Chupathingy host / Delta Control | Original typed Linux 128-MP configuration/launch plans; both publication paths disabled; bounded loopback status/catalog parsers and whitelisted core command plans. Native owned plan save and authenticated status code passed ten synthetic loopback HTTP/ownership tests; eight core tests passed. Sensitive ephemeral token headers, no global state lock over HTTP and late-response/closed-session guards | No actual engine server startup/contact/client acceptance. Native mutation requires adapter-owned private process/config receipt and remains disabled. Eight-player campaign is a distinct client-menu goal refused by the dedicated director; eight-player Firefight lacks a native wave adapter. No real MCC-client protocol bridge |
| Other editions/platforms/families | Explicit target descriptors and safe inspection/setup | No inferred network, AI/co-op or scale acceptance |

Server advertisements, legacy version integers, cache versions and protocol labels are compatibility hints. The listing lacks full signed wire-range/map-hash proof; the runtime owns final verification. See [`community_servers.rs`](../crates/spark-core/src/community_servers.rs) and [C34 results](CONTINUATION_34_ENGINEERING.md). Upstream actor/co-op code is research evidence, not Spark gameplay.

**The 128-player target remains open.** Real checkpoints are **2 / 8 / 16 / 32 / 64 / 128** compatible clients with measured frame/network/memory budgets, engine-owned AI, connected-world traversal and recovery. No checkpoint is certified by a field change, advertised cap or simulated messages. Large client loads/public stress require specific approval.

## Acceptance boundaries and sources

Registry focused tests: `node scripts/cargo.mjs test -p spark-core runtime_adapters --lib` passed eleven tests. Working-tag orchestration passed eleven pure tests; its separate explicit native compiler/field-readback acceptance also passed. Content tests: seven passed/one opt-in ignored; `mcc_steam`: 16 passed. The selected owned-installation content probe then ran explicitly and passed. Complete current C34 regression/CI/native results belong in [the engineering report](CONTINUATION_34_ENGINEERING.md); old C33 counts are not fresh results.

The host adapter passed eight focused pure tests and ten native synthetic loopback HTTP/ownership tests ([private-host/control boundaries](research/C34_HOST_ADAPTER.md), [current report](CONTINUATION_34_ENGINEERING.md)); configured 128 capacity is not tested scale. Dependency guidance passed four core planner, four native review/PE/lifecycle and three frontend merge/context tests plus scoped final native Settings/page-preview QA. Download/import, external revisions, invitations and authored portal evidence remain separately bounded above. Actual engine server/game/installer runs are absent; scoped native GUI/preflight/file-save acceptance does not grant tool execution, installation or gameplay acceptance.

The latest four-map dogleg cache, SHA-256 `5b0103b63b91add77116fc11f1bdb5f8d3cb51a115c4ad24b7e8fb6d41fbd541`, has **one scenario BSP reference / one resident BSP**, 11 connected clusters and 10 portals; current collision routes passed at 423, 440 and 394 points. This is compiled visibility within one BSP, not independent region streaming. All 11 clusters lack donor fog/weather/background sound/environment selections. Human traversal, scenery/biped physics, compiler-warning areas, retail MCC and multiplayer remain open ([current audit](research/C34_CONNECTED_WORLD_AUDIT.md), [historical challenge](FOUR_MAP_CHALLENGE.md)). Known Yoyorast V1, Bigass 2.104 and explicit Zombie Demo recovery caches have compiler proof; protected V2 remains refused. The faithful Zombie profile refuses missing custom audio; explicit recovery records its omissions. None is a universal conversion guarantee.

Pinned primary references checked 2026-10-28:

- [Chupathingy `c5a07c69589ab8d40180fc99eac993bc06b06ebb`](https://github.com/ChupathingyCE/chupathingyce/blob/c5a07c69589ab8d40180fc99eac993bc06b06ebb/README.md) — GPL-3.0 family; source/actor/co-op facts require the exact implementation.
- [OpenCE `f2597b704d59e66257dba7629f22a0f78f5f3d09`](https://github.com/OpenCommunityEdition/OpenCE/blob/f2597b704d59e66257dba7629f22a0f78f5f3d09/README.md) — AGPL-3.0 family.
- [Experimental Remix `f9ef816e9a15d94070b4c8f62a616436f8eb8349`](https://github.com/moistman42069/HaloCE-DecompRemix-VR-PC-Android/blob/f9ef816e9a15d94070b4c8f62a616436f8eb8349/README.md) — AGPL-3.0 family; experimental MCC/solo-only caveats retained.
- [Official MCC tools](https://learn.microsoft.com/en-us/halo-master-chief-collection/general/overview-tools), [official mod launch](https://support.halowaypoint.com/hc/en-us/articles/360037475251-How-to-Launch-Halo-The-Master-Chief-Collection-with-Easy-Anti-Cheat-EAC-Disabled), [H1 sync research](https://c20.reclaimers.net/h1/guides/multiplayer/synchronization/) and [portals/clusters](https://c20.reclaimers.net/h1/guides/levels/portals-and-clusters/).

Research records interoperability facts with attribution; no upstream engine implementation is copied/shipped here. Any later code/component reuse needs exact license/provenance review; public code or a process boundary alone does not settle it. All unique needs remain in [the same cumulative ledger](MASTER_FEATURE_LEDGER.md). These internal gates retain the full-feature alpha vision.
## Consolidated evidence

The [master consolidation report](MASTER_CONSOLIDATION.md) combines the existing C35, C36 and C37 format-specific evidence without widening runtime support. Native compilation, visual previews, game loading and peer replication remain separate acceptance levels.
