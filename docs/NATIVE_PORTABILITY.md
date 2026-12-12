# Native Halo preservation and portability

Spark keeps native compatibility as the default. It does not add mandatory Halo tag classes, replace native tags with Spark containers, or introduce a game networking protocol. Editor layouts, camera/take metadata, undo, provenance, assembly recipes and compatibility reports belong outside native tags. Supported exported tags remain usable by their matching native tools without a Spark project file.

## Architecture and evidence

Original maps remain immutable managed copies. Authoring changes are semantic overlays; extraction, native editing and compilation use isolated derived files. A source hash, exact target, tool identity and dependency closure are prerequisites, not proof of gameplay. Target profiles come from the existing runtime registry, including separate PC/CE/demo/Mac/Xbox/MCC/community/extension identities. A shared cache number does not make their schemas or protocols interchangeable.

The former cache patcher rewrote every placement component during an unrelated tag edit. A renderer's JSON round trip can normalize negative zero, producing an unintended native byte change. C36 writes only changed components and semantically changed fields. Its preservation verifier checks every byte against permitted field/placement spans. Unknown bytes outside those spans must be identical. This proof covers the derived extraction input; later extractor/tool serialization and cache repacking have separate evidence.

Native MCC conversion inventories all loose input tags immediately before and after H1A Tool. Added, removed or changed files withhold acceptance. The input manifest and measured inventory times remain beside the job. Intentional compatibility edits occur before this checkpoint and remain separately recorded. This adds bounded full-tree I/O; it is an integrity cost, not a claimed optimization.

Semantic comparison resolves native class/path identities and reference destinations independently of relocated cache datums/offsets. It compares only inspected fields, reports missing/unpaired data and caps displayed lists while retaining full totals. It does not certify unknown payloads, visual/audio equivalence, script behavior or gameplay. Every accepted native conversion writes readable and machine-readable semantic reports.

Portability Lab lives under **Build & playtest**, keeping diagnostics outside the world viewport. It can inspect up to eight existing profiles, report reviewed model/shader/resource/script/extension hazards, verify unchanged bytes, save reports and compare an owned validated build. **Review native changes** returns to this comparison. Spark builds imported maps through the existing MCC pipeline or builds CE609 from explicitly selected, reviewed CE tags. Standard Demo/Trial and retail PC/Mac maps can serve as the preserved CE source reference. PC, Demo and Xbox output profiles still show their format limits.

## BSP detail protection

[C20 documents](https://c20.reclaimers.net/h1/tags/detail_object_collection/) Sapien cluster-setting clears and CE/H1A detail-height shifts. Spark's BSP audio writer snapshots native detail counts and typed placement/cell/Z-reference metadata before serialization. The native source format is read by a pinned separately installed Invader, rather than treating loose tags as cache pointers.

Invader's inspected float display rounds values. Matching displayed Z references cannot establish exact native preservation after a save. Consequently, a BSP audio edit containing painted detail payload is stopped before writing; the original, copied BSP and snapshot remain recoverable. Empty-detail edits get a before/after detail gate. Unchanged whole native files remain exact evidence. This gate is intentionally conservative and covers Spark's BSP audio writer; generic external Sapien resaves are not thereby certified. A complete exact detail-payload reader and broader external-save snapshots remain work.

## Practical workflow

1. Open an owned map. In **Build & playtest**, choose **Check conversion routes** and select the editions you want to check.
2. Inspect the results. **Set up [runtime] build** opens the matching target controls for an available route. Choose the matching source files and tools, then review unsupported tags, scripts and extensions. Xbox caches can be inspected and preserved. For MCC or CE output, open a compatible source map.
3. Verify untouched native bytes. A compressed/unsupported source must use a dedicated extraction path rather than an invented byte patch.
4. Prepare a separate target tagset and use the supported build workflow. Native `model`/`gbxmodel`, generic/Chicago shaders and H1A fields need explicit target-specific treatment; class renaming is not conversion.
5. Review semantic changes and native input preservation. Repacking is not byte identity, and structural compilation is not game acceptance.
6. Load the result in the matching runtime, then test visuals, sound, scripts, gameplay and peers separately.

Primary format/workflow references: [H1 tags](https://c20.reclaimers.net/h1/tags/), [porting](https://c20.reclaimers.net/h1/guides/porting-maps/), [Gearbox model](https://c20.reclaimers.net/h1/tags/gbxmodel/) and [generic transparent shaders](https://c20.reclaimers.net/h1/tags/shader/shader_transparent_generic/). This policy summarizes independently implemented behavior; it does not copy upstream implementations. C20 documentation retains CC BY-SA 3.0 attribution. See [community credits](../COMMUNITY_CREDITS.md), [C36 evidence](CONTINUATION_36_ENGINEERING.md) and [remaining limits](KNOWN_LIMITATIONS.md).

## Demo to Custom Edition

Open a legacy map, select Custom Edition or Chupathingy in **Build & playtest → Engine build targets**, and choose reviewed CE tags containing the matching scenario and globals. Select the existing Invader tools and review Portability Lab before building. The source reference and selected CE tags retain their original hashes. Spark builds a separate output and checks engine, map type, CRC, collision availability, edited values and source script signatures. Working tags can still need manual model, shader, resource and script adaptation.

The exact Demo Zombie Apocalypse b38f3550 and reviewed native CE tag closure from d29437a7 produced CE609 9bc106b0edab1a6dd0caa79d69f46246883f70468bda090a2eed2aa8f1f41675 via Invader 5606801e. Native CRC F2A52925, 2,114 tags, 7.85/23.00 MiB tag space and zero protection or stubs. Invader reported 65 warnings including missing pickup/seat text and legacy model LOD concerns. Both caches yielded 5,940 collision and 5,503 rendered triangles in Spark. The converted map has one additional inspected placement and 722 source tag identities absent. Equal counts leave geometry, material and lighting fidelity open.

Forerunner EB0F19F8 admitted that exact CE output through Zombies → Play Solo with the owned CE bitmap, sound and localization banks. An armed Survivor moved, fired and left visible bullet impacts on BSP collision. Actor simulation and item changes were observed. The preserved Demo still needs a matched gameplay comparison of targeting, egress, sound and survival completion. This case uses recovered CE tags, and does not establish arbitrary automatic legacy conversion, a full match or Xbox output. The private runtime log was saved as spark-adaptive-demo-to-ce-playtest.log in Windows temporary files.

The comparison panel pairs relocated reference fields without treating native tag IDs or offsets as semantic changes. It shows inspected counts for geometry, placements, encounters, animation, bitmaps and sounds plus missing script signatures. The [pinned Invader source](https://github.com/SnowyMouse/invader/tree/696830ff80af227e84e7237c2ef26eb2301ed110) and [Reclaimers porting guidance](https://c20.reclaimers.net/h1/guides/porting-maps/) describe separate tools and edition-specific requirements.

## Current format and operating-system evidence

On Windows the current Spark core compiled the authored Alpine CE609 map with Invader and MCC Editing Kit Tool. Forerunner ran the resulting MCC13 cache as local Slayer. The Spark ZIP reopened from a clean library after Save. See the [Alpine native readback and open retail gate](C35_CONVERSION_RESOURCE_REPAIR.md).

The exact preserved-cache reader on Ubuntu x86-64 under WSL2 opened and structurally read back Xbox v5 Blood Gulch, the Demo v6 Zombie Apocalypse source, Custom Edition v609 Blood Gulch, retail MCC v13 Blood Gulch, the Forerunner CE609 Black Echo campaign cache and the Forerunner MCC13 Zombie Apocalypse cache. Each sample kept its original SHA-256. The five native portability tests passed. A current, owned PC retail v7 sample was unavailable. These input checks extend readback coverage without certifying a new cross-edition conversion.

The Windows-tested source at 9ee424c3 also built on Ubuntu x64 under WSL2 with the locked Rust dependencies and the embedded production frontend. Executable SHA-256 bd978281426efc2ff447f0966a1e16fb5f2d1aa5e99d2b2af2cc3a16063d9871 launched in real GTK/WebKit and imported CE609 Blood Gulch through native IPC. The existing **Validate existing CE cache** command returned a validated copy with the same SHA-256 as the preserved original, 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c. The receipt is at %TEMP%/Spark-Linux-Native-ZavYFl/linux-native.json. This is an unpackaged WSL desktop check. AppImage, Debian installation, native Linux recompilation and physical GPU behavior still need acceptance.

Use reviewed CE tags and Invader for the supported CE609 build. The verified CE-to-MCC route requires the matching classic resource banks, Invader, an editable MCC SDK tagset and MCC Editing Kit Tool on Windows. Retail MCC package installation also needs matching Excession metadata. PC, Demo, Xbox and legacy Mac output compilation remain unsupported in Spark. Extended caches require an explicitly compatible authoring toolchain and runtime. Linux AppImage and physical desktop acceptance remain open. macOS needs an Apple build and test host with the native dependencies and a matching game toolchain for runtime acceptance.
