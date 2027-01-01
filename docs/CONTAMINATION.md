# Project Contamination

Supplementary experiment register and shared contract v1. Excluded from the master completion count. Spark owns source decoding, conversion, provenance and target compilation. Forerunner owns simulation and runtime checks. Use existing native maps and --spark-check-map for handoff. No new runtime format, implicit capability or distribution permission.

## Asset record v1

Keep the source game, edition, source file SHA-256, tag class, full datum, path, raw tag digest, resource dependencies and native placement together. Retain the original local source by hash. Resolve each reference by class and full identity in the matching cache or identified companion. Never substitute a matching filename alone. Unsupported data stays linked to its source, with its native type and a reason. Record target game, output identity, exact build hashes, and per-property results (preserved, approximate, missing dependency, unsupported, extension required, lost, unverified). Reject silent loss. Only exchange derived native map hashes and acceptance receipts between projects. No proprietary bytes in this register.

## C-001 · Halo 2 MCC to Halo CE static scenery

Read-only probe using the edition_maps.rs MCC chunk, placement and tag directory layout. Zanzibar SHA-256 563bef8cc5f8f8cf28112eff44f4e1377e1f012b69f65e3e2e9a04484c497ca7. Placement 25 of 36 (zero-based), palette 21, scenarios\objects\human\residential\no_swimming\no_swimming. Native position (-13.630750, 29.583698, -3.061773), rotation (-1.365340, 0, 0). Typed reference candidates checked against the class and full datum in the local index. These are decoded tag record hashes, not geometry or image hashes.

| Record | Datum | SHA-256 or dependency |
| --- | --- | --- |
| Scenery | e2dc00c6 | 40b43e2f2221efa0624a6dd88ee3db354fd3902eaa6ce206a54fb637ecd1e3ed |
| Model | e2dd00c7 | cf8ba116210dc68f5aa7281c14999af1e7e58006c0d59ba5f2a9675b302966db |
| Render model | e2de00c8 | 89c8373279aca837772c94abf3f9ebaeb554b4f5ec6f1e01e61df5fb92e72bc6 |
| Collision | e2e200cc | 4ea9fc3f2a0b66955adaaad1ef7da4d36ac5c8b580dc5e212077fd8918241529 |
| Shader | e2df00c9 | dfaa182762a47909fc73ff1dfef6fbaf5289b50aac3d557c7d01f5f62d4962a8 |
| Bitmap | e2e000ca | 9b23b183f707b2384e64f50162d0af6d4bbc1c15edd50dafa6167070160c03c2 |
| Template | e1ab429e | external shaders\shader_templates\opaque\tex_bump, unresolved |

Source parsing partial. Two rigid mesh buffers decoded independently. The sign’s five DXT1 image payloads were read from the installed companion. UV alignment against a rendered texture, material mapping and collision shape remain unverified. Conversion, visualization, native compilation, rendering, physical interaction, gameplay, host/guest sync and save/reopen all pending. Use disposable CE copies only. Compare matched cameras and distinguish local clients from independent machines.

The MCC tag inspector now follows the sign’s six read-only links in source. Independent in-memory checks confirmed all six class and datum pairs, including the external template. The render material uses the second reference (+8) in its 32-byte entry. The first is null. Native reader and desktop verification remain pending. No playable CE conversion claimed.

**Rigid geometry export.** Open Halo 2 MCC → Tags → Rigid models for OBJ export. Select a model and choose Export rigid model as OBJ. Local positions, normals, UVs and one shader identity are retained. The OBJ excludes collision, textures, animation and placement. Source is read again and checked against the open map hash. This original Spark decoder uses observed local MCC section descriptors. No third-party implementation was copied.

Independent in-memory extraction found two matching layouts among 42 local Zanzibar render models. Both passed the existing Spark OBJ serialization check. The sign (e2de00c8) produced 40 vertices and 24 triangles. All face directions agreed with vertex normals. Directory plus buffer SHA-256 d6db5c04d3bce7cb3817e71efe431697bd87952941c9be5d8d3400218197620e. The dumpster (eea201fc) produced 209 vertices and 212 triangles. Directory plus buffer SHA-256 8d7d8a67c46d6fcc7814f49b766b0958beead72a25073bf73dbcd19667baf240. Six malformed sign cases rejected. The native reader test and installed export remain pending.

**Bitmap inspection and export (source only).** Open the original MCC map beside its matching textures.dat. In Tags choose Bitmaps or follow the model’s Shader → Bitmap. Use Preview from textures.dat, select the image, then Export DDS with original mip levels. Flat DXT1/3/5 and BGRX8/BGRA8 only. The preview uses the top level. DDS exports keep the original pixel blocks. A local companion is required. Structural checks cannot prove that a different same-layout companion belongs to this edition.

Independent read-only Zanzibar probe used Spark’s existing base64 and DDS preview decoder on reconstructed DDS data. 283 flat images decoded, 1,280 mip levels accounted for, 12 raw blocks. The five sign images are 128 × 256, seven levels, 21,848 bytes each before the DDS header. Their full payload hashes are in the installed reader test. No companion data copied into the repo. This original Spark reader uses local format observations. Native Rust decompression, desktop save, textured alignment, CE import and in-game output remain unverified.

**Textured geometry handoff (source only).** Select a rigid render model with one resolved local shader and bitmap. Choose Preview textured model, select an image and use Export textured OBJ ZIP. Keep the OBJ, MTL and DDS together. source.json records the map and pixel hashes, model, shader and bitmap identities, selected image and conversion limits. Only the base color is approximated. The ZIP is a local interchange file, not a compiled CE tag or map.

The original sign has its front top edge near V = 0.004 in the DDS. Convert V once to bottom-left OBJ coordinates. In-memory Three.js OBJLoader ray samples confirmed top, bottom and horizontal orientation on the sign. Independent ZIP readback matched material references and retained all five selected DDS payloads byte for byte across five separate bundles. The preview shares Spark’s imported mesh renderer and draws on demand. Installed WebGL appearance, native collision, CE compilation and gameplay remain unverified.

C-001 collision update. Export ZIP with collision follows the unique parent model to a local single-node collision tree. The separate collision.obj preserves local positions and material groups. The Zanzibar no_swimming fixture (coll e2e200cc) passed in-memory face reconstruction and ZIP readback with 16 vertices and 24 triangles. Invalid planes, edges, surfaces and vertices were rejected. This supersedes the collision exclusion only for that optional export. Native reader execution, desktop use, CE physics and gameplay remain unverified.

C-001 CE source handoff. Export Halo CE source ZIP uses Spark’s JMS 8200 writer for models/base superhigh.jms and physics/base superhigh.jms. The local Zanzibar sign passed independent in-memory readback of every position and triangle in both files, render UVs and the selected DDS bytes. These are source files only. The CE importer does not automatically bind the DDS or consume this archive as a compiled asset. Bitmap conversion, material binding, native build, placement and gameplay remain open.

C-001 texture source. The CE archive now includes a material-named TIFF in bitmaps when it fits the existing entry limit. Larger supported images can be exported separately. All five Zanzibar sign images passed TIFF dimension, orientation, straight alpha and pixel readback against the existing DDS decoder. The original DDS mip chains remain byte-identical. CE bitmap tag generation and shader assignment are still pending.

C-001 existing CE bitmap replacement. Copy texture for CE holds one original DDS per window. Shared tag can preview the copy, and native artwork review can propose replacing a compatible working bitmap. This replaces shared artwork, not a new shader or tag. The existing artwork path fits the top image to the target, then Invader rebuilds levels. Original mip bytes are retained in the copy only. All five sign DDS files passed byte comparison across copy and replacement. Clearing and invalid input handling passed. Installed material preview and candidate build remain open.

C-001 direct placement. Copy model for CE keeps one visible mesh in the window. Asset Library → Place copied model sends its generated OBJ and source identity comments through the existing project asset writer. Successful import clears the pending copy. Use Details for a CE material. This path uses render-derived collision eligibility, not the separate Halo 2 hull. Zanzibar model copy and clear passed in memory. Native registration, Undo, reopening, build and gameplay remain pending.

C-001 linked collision placement supersedes the visible-only limitation above. Copy model with collision for CE embeds a bounded collision OBJ in the same hashed asset. Spark stages separate physics and render JMS with the same transform and checks their bounds separately. CE uses the assigned material for both, without reproducing Halo 2 material responses. The visible-only alternative still needs closed geometry. Zanzibar in-memory checks found 16 boundary edges in the visible mesh and zero in the copied hull, with two closed components, no winding conflicts and two possible T-junctions. The Rust reader, staged build, native collision and traversal remain unverified.

C-001 revision handoff. Asset Workshop OBJ export checks the registered source hash and appends parsed collision geometry without copying arbitrary comments. The geometry review and approval paths rebuild the same candidate with baseline collision if an external editor stripped it, without changing the working file. The review warns about alignment. Linked OBJ serialization matched the Zanzibar collision payload in memory. Windows line endings, stripped-comment recovery and native registration have source tests awaiting guarded execution.

C-001 inspection. Show collision draws the same gold outline in the Halo 2 textured preview and Asset Workshop. Workshop requests the hash-checked source shape used by floor snapping, with linked and render-derived sources distinguished. The Zanzibar outline returned 24 edges spanning the 16 source vertices without coordinate changes. Visual and native acceptance remain pending.

## Remaining experiments

C-002 source evidence below. All gates untested for C-003 weapons, C-004 vehicles, C-005 characters, C-006 equipment, C-007 environment, C-008 mixed combat, C-009 disposable MegaWorld derivative and C-010 reverse conversion. Track each host independently.

C-001 private CE material and runtime handoff (source only). A new single-material CE placement uses the copied texture. In Details, choose a map shader to override it or Saved model texture to restore it. The sign's second image has seven DXT1 levels at 128 × 256, payload SHA-256 ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312. All five image chains passed in-memory decoding. The existing ce-scenery check with SPARK_QA_ZANZIBAR_SIGN=1 now requires two different builds and matching runtime map hashes. Each receipt links the copied source hash, placement, shader and bitmap IDs, pixel digest and collision samples. The revision changes image 2 to image 1 (payload SHA-256 b9333b607c88a74d3fe3794d7d6924aad12c85c38f73aeef1fc27200dd9b1aeb) through the placement Inspector, checks Undo, Redo and Save, and compares the geometry and collision bytes. One synthetic pair passed and eight inconsistent pairs failed. No native receipt yet. Rendered gameplay, physical contact, and the original shader's unresolved effects remain unverified.

C-001 editable shader check (0b48360d). In-memory CE source ZIPs from the five Zanzibar sign images with reconstructed bitmap headers, no default impact, group 2 ice and remaining faces stone. Invader-edit checked 15 exported shader_model tags. Each passed checksum and base_map readback with zero default UV scales and both two-sided and not-alpha-tested flags clear. Visual material read dirt, physical materials stone and ice. Changed each temporary tag to wood, reopened, restored and reopened again with matching checksums and references. No runtime surface response or installed export inferred.

C-001 editable bitmap check. All five Zanzibar images passed Invader edit and reopen using reconstructed CE headers in the source ZIP exporter. Invader changed detail_fade_factor to 0.25, retained its checksum validity and preserved every byte of seven DXT1 levels per image. The installed test now checks the same edit on a disposable copy of the exported second image. Actual installed writer and gameplay remain pending.

C-001 bitmap handoff. All five pinned Zanzibar source TIFFs were compiled with Invader bitmap 32-bit and zero additional mipmaps. Each resulting tag contained the complete 128 × 256 preview converted to BGRA byte for byte. This checks only the base image. Export CE bitmap tag now uses the existing native scenery writer in source. The installed sign check requires the second image's original DXT1 payload and seven levels. Rust verification follows below. Installed editor acceptance remains pending.

C-001 source checks. Standalone and ZIP bitmap exports compare every mip byte and the CE body checksum. A synthetic two-level DXT1 test with Node zlib rejected a damaged sequence and a changed final mip even after resealing the latter. Installed seven-level sign verification remains open.

C-001 native readback after 4e4d66e0. Guarded spark-core edition_maps::tests::installed_map_edits on the pinned Zanzibar map above and its local textures.dat passed all five payload digests, seven levels per image, byte-identical CE tag payloads and stale digest rejection. The edited map copy reopened with the same tag directory and the original retained its hash. This does not verify the desktop export button or in-game appearance.

C-001 private Windows 8fbe381c. The fixture hash matched the pinned Zanzibar source. checkZanzibarSign reached cleanup after preview, collision overlay, image 2 standalone bitmap and matching CE source ZIP, Invader checksum and edit/readback (128 × 256 DXT1, six additional mips, all bytes retained), shader and in-window copy assertions. The suite failed at line 1002 on an undefined filter handle and the GPU guard reported 100%. Reset now targets Tag type and verifies empty search. Full paired session and release acceptance open. Build 407 s, job peak 4019 MiB, temporary peak 2,217,577,798 bytes, disposed.

C-001 follow-up, private Windows 6a4c5891. The [paired editor run](COMPATIBILITY_MATRIX.md#edit-two-objects-in-one-mcc-copy) passed all five cases including the sign assertions and complete filter reset. This verifies desktop export and Invader readback, not CE gameplay or installed Latest.

C-001 CE transfer. Private 57237328 exposed the Y field over Show collision. On 39886acd the placement preview passed collision and alternate texture checks, then the exact Placement for copy and export label could not be found. Stabilized the selector name and separated its label from the control in the narrow panel. Forerunner 400da259a371fc6d0b083fcf930d63f89b12a3435cc2680d3e96c50664f90c9c was pinned but gameplay was not reached. Temporary peak 2,408,505,996 bytes, disposed. Next gate uses SPARK_QA_ZANZIBAR_SIGN=1 with node scripts/test-workspace-lifecycle-native.mjs --candidate ce-scenery.

9b48f380 private desktop reached CE Play after copying the sign and completing placement checks. No live Slayer confirmation within 180 s. No compilation or runtime claim. The first run lacked phase evidence. Build 409 s, peak job commit 4013 MiB, temporary peak 2,510,319,159 bytes disposed.

67060602 private Play stalled at shader selection before gameplay (417 s build, 4027 MiB peak commit, 2,485,318,527 temporary bytes disposed). Isolated H1A Tool model reproduction truncated the numbered shader to 31 bytes. Spark now selects the existing Invader render path for longer CE shader names and rejects unresolved custom-model prompts. Five guarded checks passed, including full shader readback with separate collision and tiled control (11 UV pairs and five surfaces each, 71 s job, 3790 MiB peak commit, 565,817,472 temporary bytes peak, cleaned). ab914d15 cleared the prompt but the CE cache impact check blocked Play (589 s, peak temporary 2,555,458,144 bytes disposed). Native test reproduced dirt for both stone and ice. Use short collision group names independent of artwork, set and read back explicit types with Invader before compiling. 32435ae3 failed on the mixed sign (ice name missing, 572 s, 2,488,987,610 temporary bytes disposed). Excluded render permutation suffixes from linked physics. Three native checks passed including mixed long name and explicit ice (71 s, 3921 MiB peak commit, 565,878,044 temporary bytes disposed). e4b4c63b private Windows build passed (419 s, 3978 MiB peak commit). Desktop guard stopped at 97% GPU before sign acceptance, 2,382,133,973 temporary bytes peak disposed. The guarded owned_ce_long_shader_and_linked_collision fixture now stages a saved DXT1 image. Actual compiled tags retained the full render shader, 11 UV pairs, five collision surfaces and metal_thin plus ice (67 s, 3886 MiB peak commit, 535,983,915 temporary bytes peak, cleaned). a88a6de0 private Windows build passed (407 s, 4016 MiB peak commit). GPU guard stopped the desktop session at 100% before placement completed (2,406,179,316 temporary bytes peak, cleaned). Separate CPU checks passed for baked variant preflight and placement matching with missing rows (79 s, 3883 MiB peak commit, 535,983,917 temporary bytes peak, cleaned). b2ec5c32 Windows build passed (415 s, 4015 MiB peak commit), guard stopped at 96% GPU before placement, 2,398,401,449 temporary bytes peak disposed. Avoid another standalone build for this case. Queue mixed metal/ice CE cache readback and both playback revisions for the next free GPU session.

### C-001 native Play and revision passed · 2026-12-30

Private Windows 1f1069bb853126c8b67a1535d67dc08eebcfcf8e (c7d5a2dfa8aba34cb1dee6311e82207afc57c2358207cb4ef2005b98a7f035e0), Forerunner 400da259a371fc6d0b083fcf930d63f89b12a3435cc2680d3e96c50664f90c9c. Guarded ce-scenery with SPARK_QA_ZANZIBAR_SIGN=1, original CE Blood Gulch 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c.

| Saved revision | Compiled CE map SHA-256 | Native DXT1 payload SHA-256 |
| --- | --- | --- |
| Zanzibar sign | bac53c0497dd5f5caecd29e3ef66a55ac2d8950721b7116b49aede39432a16f6 | ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312 |
| Changed artwork | b20ece8c6b6cbb508d52764019de29e595f8ebd3c4f301d978edc04651111078 | b9333b607c88a74d3fe3794d7d6924aad12c85c38f73aeef1fc27200dd9b1aeb |

Both loaded through Play. Local Slayer spawn and stop passed. Each cache had one sign at (60, −120, 8), 24 render triangles, 128 × 256 artwork with seven levels and 336 collision samples covering 12 ice and 12 metal_thin triangles. These are authored CE surface assignments. Visual texture alignment, physical impact behavior and other models remain separate checks. This private candidate did not replace Latest.

Build 416.4 s / 4010 MiB peak commit, desktop job 288.1 s / 5180 MiB. Total 713.7 s. Peak temporary logical bytes 4,120,980,248, cleanup confirmed.

## C-001 · Rendered artwork revision

Private Windows 0cfc4d37 with the same Forerunner 400da259 and CE Blood Gulch source above. Set SPARK_QA_ZANZIBAR_SIGN=1 and SPARK_QA_SIGN_VIEW=1 for the guarded --candidate ce-scenery case. The isolated fixture placed the sign at (66.9097, -120, 4.37), yaw 180 degrees, facing a fixed local Slayer start. Play loaded both saved revisions. Separate D3D11 runs using the same cache hashes and resource banks each recorded nine stationary observations at (66, -120, 4).

| Artwork | Compiled map SHA-256 | Frame 300 BMP SHA-256 |
| --- | --- | --- |
| 2 | ee1ecffaeca56581c27c9ceac5596bf8dcbdc64650e2406ba8b61c7c1ac22a01 | 6debfd8a916e1877b946dd799fcf5719e9649ce627e825b1204cd627bf9bf149 |
| 1 | 0657d906a0a8012a2bec27e21fd6c17cc7cada2df588b30c1895a2837095498a | 06d2f3e28ffc5c8880774dd6d0a6913a8884013236e1688fe436a75d69d7c824 |

At 640 × 480, 1,557 pixels changed by more than 32 in at least one color channel in the center crop excluding the reticle. Zero changed in the corresponding control crop 190 pixels left. This verifies a visible revision. Exact visual orientation against the source image, impact response and peer synchronization remain open. Total 769.9 s, desktop 342.9 s / 5305 MiB peak commit, temporary peak 4,738,278,760 logical bytes disposed.

### C-001 player collision

Private candidate 7b3afec1 used the same sign fixture and Forerunner 400da259. On both native Slayer maps the player started at (66, −120, 4), held forward and remained at (66.699, −120, 4) from ticks 330 through 420 with throttle 1.00 and full health. The sign origin was 0.2107 units ahead. At tick 480 the player had passed the sign on opposite sides in the two runs.

| Cache SHA-256 | X, Y at tick 480 |
| --- | --- |
| 3835f72a0618184eecdf0be5401d9803f9f4a4a339cb5bf74a8523732d4fe0e4 | 68.032, −122.105 |
| 26de63882afdf08d8398224e89760a1ee7ca654f221fb93a07bcb1b64aa45c47 | 68.107, −117.895 |

The frame comparison changed 1,558 center pixels and zero control pixels. This covers local infantry collision and clearance only. Projectile material response and synchronized peer contact remain open. Guarded batch 794.9 s, desktop 374.3 s / 4968 MiB peak commit, 4,715,971,984 temporary logical bytes peak, disposed.

### C-001 paired player collision

Private Spark aa69be1d, Forerunner 400da259, SPARK_QA_SIGN_PAIR=1 with SPARK_QA_ZANZIBAR_SIGN=1 and --candidate ce-scenery. The two local CTF processes used compiled CE SHA-256 84b92196cf93150350dad51205d12e728ea6786fc19d3abde9d05d1b7c677328. Reversed starts previously left both players dead. Use the team's nearer flag for these Blood Gulch starts, blue at Y −120 and red at Y −150.

Both logs placed guest slot 1 at X 66.699 under forward input, with a common interval from tick 211 through 301. The host moved past the sign in the parallel lane to X 68.024 in the host sample and 68.073 in the guest sample. This confirms same-PC network contact on the first artwork revision. Independent machines, projectile effects and other models remain open. Guarded 771.5 s, desktop 347.5 s / 7005 MiB peak commit, temporary peak 4,674,504,455 logical bytes disposed. No installed changes.

Mixed CE build reports now retain compiledSurfaceMaterials by collision node and partition. Index materials by zero-based native surface, never by source triangle. The guarded collision reader test passed (68.5 s, 555,544,048 temporary logical bytes peak, disposed). The sign check now requires one populated partition with both material IDs. That assertion passed on installed Spark dcbf5ccb. Projectile response remains pending a Forerunner build with scenery-impact output. Existing paired contact evidence stands.

Installed C-001, dcbf5ccb and Forerunner 400da259, SPARK_QA_SIGN_VIEW=1 and SPARK_QA_ZANZIBAR_SIGN=1 with --installed ce-scenery. Four checks passed. Native CE caches 510d0d8f56bdc9727189dbd93cd9d8f77ca4e2a504bbc693a3b889170599cddc and f0fc9b8e04962bebdda7b327b5c067edb2217327d7e76785ef49f4fb17008952 matched gameplay hashes. Both produced node 0 partition 0 material sequence [6,6,31,31,31,31,6,6,6,6,31,31]. Matched frames 3d87deb57d82b6a2babda4db3c2c5a0676a5be5cb05c7a747628d9b9d1f0723f and 64ba9876302d37d529ada57793f842ee79d2448d33e6488e98a767a0c7f2631e differed at 1,554 center pixels and zero control pixels. 354.94 s, 4928 MiB peak commit, 2,618,271,952 temporary logical bytes peak, disposed.

## C-002 · Halo 3 material references

Source parsing only. Guarded guardian_material_tiling passed on MCC Guardian edaf64dbe716dd14972b3fd3bf3f3277881a18163b77cda16b830459f5d16504. Shader 106 sky_guardian_treebark_a uses bitmap e1e4006e twice with scales (5, 2.5) and (10, 5), both offsets zero. Independent byte inspection agreed. Wrong class and name rejected. Map hash unchanged. 77.406 s, 3872 MiB peak commit, scratch disposed. The source UI adds Show textures on Halo 3 rmsh rows. Bitmap extraction, CE conversion, compilation and runtime acceptance remain open.

Private Windows 51289d8e7e66b03910f297b5542a86b526a44ed0 (SHA-256 1bea7f16139f2862c53ea5e66571e6d34f86b9b3212ce0422df4dbda5f011fb9) passed SPARK_QA_GUARDIAN_MATERIAL=1 with desktop.mjs playtest --verify-only. Actual tag browser opened Guardian, filtered rmsh, showed both scales and names on shader 106, collapsed them and showed bump and self-illumination on 164. Source hash unchanged. Guarded 366.708 s, minimum RAM/commit 14722/24430 MiB, temporary peak 2,198,012,571 bytes disposed. Latest unchanged.

Guardian 106 local preview. Independent layout references from Gravemind2401/Reclaimer 36224d7a4581f2a1f255099bf706aa56be9f6e21, Halo3 ResourceIdentifier.cs, CacheFileResourceLayoutTableTag.cs and Config/CacheFileResourceGestaltTag.config.cs. No upstream code imported. Native guardian_material_tiling passed, source hash unchanged. Secondary page 1421 decoded to 262144 DXT1 bytes matching independent raw inflation SHA-256 60c417c32cb4ae3de8b74bc19d1739fb88b53beb5b59620dde4bde34a20cd94a. One payload for both slots. Shared pages were metadata only at f504d61a. Subsequent Guardian 164 native check passed shared.map base DXT5 and detail BGRA8 against independently inflated payload SHA-256 values in guardian_material_tiling. Fixed sibling only, matching MCC build, bounded standalone pages and unfinalized CRC check. DXN and packed primary pages remain metadata only. Shared desktop check pending. Private Windows f504d61a (SHA-256 2d1bbbc7e01c332d12d17ca9d55e54f9298c176b9ab09d8599a1dcc0ce883001) passed Show textures, visible 512 × 1024 canvas with varying red values, hide and switch to shield metadata, unchanged map. Guarded batch 384.799 s, peak 2202016854 temporary bytes, disposed. Installed preview and conversion pending.

The same Guardian core check now resolves template roles, including separate base and detail uses of the same bitmap at different scales. Shader 164 resolves base, detail, bump and self-illumination. References at the same pin by Gravemind2401: [RenderMethodTemplateTag.cs](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Blam/Halo3/RenderMethodTemplateTag.cs), [MCC header](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Blam/MccHalo3/CacheFileU6.cs) and [namespace metadata](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Resources/MccHalo3Strings.xml). No implementation copied.

Layout research only, [Gravemind2401, Reclaimer ShaderTag.cs](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Blam/Halo3/ShaderTag.cs), GPL-3.0, commit 36224d7a4581f2a1f255099bf706aa56be9f6e21. Independent Spark reader. No source or assets bundled.

Guardian bitmap metadata: guarded guardian_material_tiling verified shader 106 uses 512 × 1024 DXT1 xRGB with 10 additional mipmaps. The four shader 164 images are 256 × 256 with 8 additional mipmaps, in order DXT5 linear, A8R8G8B8 xRGB, DXN linear and DXT1 xRGB. Native core 52.507 s, 3843 MiB peak commit, 570,302,156 temporary bytes peak disposed. Types passed. Desktop metadata display and actual pixel extraction remain pending. Layout reference only: [Gravemind2401/Reclaimer BitmapTag.cs](https://github.com/Gravemind2401/Reclaimer/blob/36224d7a4581f2a1f255099bf706aa56be9f6e21/Reclaimer.Blam/Blam/Halo3/BitmapTag.cs), same GPL-3.0 pin, independent reader.

## Reference review

[Gravemind2401/Reclaimer](https://github.com/Gravemind2401/Reclaimer) (GPL-3.0) and [General-101 Blender toolset](https://github.com/General-101/Halo-Asset-Blender-Development-Toolset) (MIT) are reference candidates only. No source imported. Pin contributors, revision, available PR and applicable notices before any adaptation.
