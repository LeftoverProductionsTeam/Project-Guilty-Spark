# Third-party notices

The original Project Guilty Spark code is [MIT](LICENSE). This does not relicense its dependencies, Halo content, external tools or attributed documentation.

## Distributed application and build dependencies

Static glTF and GLB model import uses the following Rust crates.

- `gltf` and `gltf-json` 1.4.1. Copyright (c) 2017 The gltf Library Developers. [MIT](docs/licenses/0e6c282dfcb08a031c37b8f851fe5813fad63612e88a29dbe5121d727d67bbf2.txt) or [Apache-2.0](docs/licenses/3708458dee7f359ac6c9c5558023ed481be87e5372c43ebd7f2ca7ad23c12026.txt).
- `gltf-derive` 1.4.1 declares [MIT](docs/licenses/f71fd5946d6674af304514dc7b3b4272aa9117052dd347fb3a9dc9679f33d95f.txt) or [Apache-2.0](docs/licenses/3708458dee7f359ac6c9c5558023ed481be87e5372c43ebd7f2ca7ad23c12026.txt). It adapts `validator_derive`, copyright (c) 2016 Vincent Prouillet, under the linked MIT notice.
- `inflections` 1.1.1. Copyright (c) 2016 Caleb Meredith. [MIT](docs/licenses/fe5c9498374de7953275f83f35565b289f377ceab4a28d04c7da87723e02a372.txt).
- Embedded buffer decoding reuses `base64` 0.21.7. Copyright (c) 2015 Alice Maz. [MIT](docs/licenses/0dd882e53de11566d50f8e8e2d5a651bcf3fabee4987d70f306233cf39094ba7.txt) or [Apache-2.0](docs/licenses/a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2.txt).

CE scenery reduction uses the meshoptimizer 1.1 simplifier included with Three.js. Copyright (C) 2016–2026 Arseny Kapoulkine. [MIT license and notice](docs/licenses/f03037ca7bad1e3eb7f4a63fa6084a8baabd5ba30d3c239a9a7f35705d873e26.txt).

React, Three.js, React Three Fiber/Drei, Lucide, Tauri, Vite, TypeScript and their transitive packages retain their upstream licenses. Rust dependencies include serde, SHA-2, chrono, rusqlite, ZIP/Deflate and native platform bindings. SQLite's engine is public domain; its Rust wrapper and other bundled code have their own notices.

C39 adds rustls 0.23.46, rcgen 0.14.10, their ring-based cryptographic provider and resolved certificate/cryptographic dependencies for private session TLS. Their individual license expressions and available notices are included in the regenerated inventory; Spark's MIT license does not replace those terms. Unreal Multi-User, Blender Multi-User, Automerge and Yjs were architecture references, not embedded implementations.

Read the packaged notices without a network connection in **Community Thanks → Offline licenses and notices**. The viewer distinguishes standard license terms from package-specific notices. The [integration credits](CONTRIBUTORS.md#integrated-upstream-work) distinguish original Spark and Forerunner work from external tools, patches and libraries.

The exact declared license expressions, versions and collected license texts are in [the dependency inventory](docs/DEPENDENCY_LICENSES.json) and [license texts](docs/licenses/). This inventory covers resolved/installed build packages, including platform and development packages that are not all bundled in the Windows executable. It is provenance evidence, not a legal compatibility certification. Lockfiles remain the source of exact dependency resolution. Regenerate with `node scripts/generate-notices.mjs` after dependency changes. Run `node scripts/generate-notices.mjs --verify` to check the collected texts and identify packages without a package-specific file. Source pins in the inventory identify exact supplemental notices.

WebView2 and OS/native prerequisites retain Microsoft/platform terms. System GTK/WebKit frameworks on Linux are not declared MIT by this project. Platform build recipes do not imply those frameworks are redistributed inside the Windows package.

## Optional Steam test module

The separately built Spacewar test helper uses [steamworks-rs 0.13.0](https://github.com/Noxime/steamworks-rs), steamworks-sys 0.13.0 and paste 1.0.15 under their MIT/Apache-2.0 terms; their collected notices are included in the dependency inventory. The optional `steam_api64.dll` is Valve's Steamworks SDK 1.64 runtime and retains Valve's terms. It is not covered by Spark's MIT license. See Valve's [Spacewar SDK example and redistributable runtime instructions](https://partner.steamgames.com/doc/sdk/api/example). The main Spark executable does not embed or load this DLL; it starts the explicitly selected, separately verified helper only for a requested Steam operation. App ID 480 is a development/test identity, not a registered production Spark identity.

## Community runtime and asset attribution

[Contributors](CONTRIBUTORS.md) identifies individual work, original projects and pinned sources. [Community credits](COMMUNITY_CREDITS.md) retains historical research and tutorial attribution.

- **ChupathingyCE Forge HMV.** Spark implements the documented file format independently. The upstream engine and codec are GPL-3.0-or-later. Forerunner retains the original codec notices for BirchWoodGod and The Chupathingy contributors. See the [import record and PRs](CONTRIBUTORS.md#integrated-upstream-work). [Earlier format reference](https://github.com/ChupathingyCE/chupathingyce/tree/1b732f52d73f214d4f0068178d45753cca56dcf3/port/linux/game)
- **OpenCE, OpenCE Forge/Faber, and OpenH1.** Optional runtimes retain their own notices and license terms. The currently pinned Spark packages identify AGPLv3 in their bundled notices. Spark uses native tools, format compatibility and separately installed runtime packages. [Runtime compatibility and packages](docs/COMPATIBLE_TOOLS.md)
- **Forerunner.** The companion repository contains its own applicable AGPL/GPL notices and inherited history. Spark connects through its documented companion contract. [Forerunner licensing](https://github.com/LeftoverProductionsTeam/Project-Forerunner/blob/main/LICENSE), [upstream provenance](https://github.com/LeftoverProductionsTeam/Project-Forerunner/blob/main/UPSTREAM_FEATURE_MATRIX.md)
- **CMT Elite FP Arms.** The archive readme names MMAMONSTERRR-D92209 and credits Teh lag. It asks for attribution and lacks an explicit redistribution grant. The model, shaders, bitmaps and disposable test cache are excluded from Spark distributions. [Original package](https://www.halomaps.org/hce/detail.cfm?fid=5764)

Record an imported asset’s creator, source and applicable permission in the Preservation record. Attribution and local use do not establish a redistribution license. Include the original notice required by the creator when sharing approved work.

## Optional tools and research

Invader runs as a separate GPL-3.0-only tool. The source repository includes [GPL-3.0-only patches for two optional Invader builds](scripts/patches/README.md). The Spark application contains no Invader binary. H1A/HEK, Guerilla, Sapien, Standalone, OpenSauce, MEK/Reclaimer and other companions retain their own licenses and are not bundled. Decompiled SAMPLE CODE and historical archive executables were not incorporated or executed.

c20 / The Reclaimers Library text is CC BY-SA 3.0. See [community credits](COMMUNITY_CREDITS.md), each linked original page and the [C33 research digest](docs/research/C33_RESEARCH_NOTES.md), whose attributed adaptations retain that license. New code implementing independently verified format facts is original MIT code. No general MIT claim is made for imported documentation or future contributions.

Earlier provenance details remain in [the historical third-party record](docs/THIRD_PARTY.md).

The MCC adapter profile uses address-layout facts attributed to Maurice Dix / Burnt-o, HaloCheckpointManager, pinned revision c5f4069a9e79060d0eeb85105636fe17b6b77563. Its MIT notice is retained at [docs/research/LICENSE-HaloCheckpointManager.txt](docs/research/LICENSE-HaloCheckpointManager.txt). HCM implementation binaries are not bundled.

## Release-specific credits and embedded notices

The resolved inventory covers runtime, build and development packages. The entries below preserve text found outside standalone license files.

- **r-efi** lists Red Hat, Inc., Microsoft Corporation, David Rheinsberg and the contributing authors in its original AUTHORS files. Preserve the separate [5.3.0 credits](docs/licenses/ff92bed461f50338dd703a9ba9aee496a425957873df1d91192776e4bdf5dda7.txt) and [6.0.0 credits](docs/licenses/d027e91dbc9cdbb2f1190068e498bd6b61cff022b6a032b191021ba658d96111.txt). The original revisions are [97b55bed1c2c91dcbf787674849f05337ff80b33](https://github.com/r-efi/r-efi/blob/97b55bed1c2c91dcbf787674849f05337ff80b33/AUTHORS) and [7e1b0322d31d625f81a5656096330934f9cd835d](https://github.com/r-efi/r-efi/blob/7e1b0322d31d625f81a5656096330934f9cd835d/AUTHORS).
- **selectors 0.38.0**, The Servo Project Developers. The [original source header](https://github.com/servo/stylo/blob/572ecba2d1600e7c3d490586692a209faf703baa/selectors/lib.rs#L1-L3) and [MPL 2.0 terms](docs/licenses/1f256ecad192880510e84ad60474eab7589218784b9a50bc7ceee34c2b91f1d5.txt) are included.
- **@mediapipe/tasks-vision 0.10.17**. The [published package](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.17.tgz) contains [The MediaPipe Authors’ 2022 and 2023 headers and The Closure Library Authors’ notice](docs/licenses/ca6ba2c51a49d9f4607ef18613d3cb539a836d6d2ee91110b668571ec78cc6ec.txt) in vision.d.ts and vision_bundle.mjs.map. [Apache 2.0 terms](docs/licenses/3708458dee7f359ac6c9c5558023ed481be87e5372c43ebd7f2ca7ad23c12026.txt). The release is pinned by its pnpm integrity value. The registry did not identify a Git commit.
- **stats-gl 2.4.2**. [Renaud Rohlinger’s published package](https://registry.npmjs.org/stats-gl/-/stats-gl-2.4.2.tgz) declares MIT. The registry lists [c12b2e391d5a88616e0b30f3c7f0577966426239](https://github.com/RenaudRohlinger/stats-gl/blob/c12b2e391d5a88616e0b30f3c7f0577966426239/package.json), whose manifest reports 2.3.1. The release archive is the version reference. No package-specific license text was found.
- **maath 0.10.8**. The [release](https://registry.npmjs.org/maath/-/maath-0.10.8.tgz) and [versioned manifest](https://github.com/pmndrs/maath/blob/626d198fbae28ba82f2f1b184db7fcafd4d23846/packages/maath/package.json) declare MIT. The following notice covers Max Kaufmann’s [Quaternion Damp component](https://github.com/pmndrs/maath/blob/626d198fbae28ba82f2f1b184db7fcafd4d23846/packages/maath/src/easing.ts#L321-L326). It is reproduced from dist/easing-da79d042.cjs.prod.js. Package-wide copyright text remains unverified.

```text
/**
 * Quaternion Damp
 * https://gist.github.com/maxattack/4c7b4de00f5c1b95a33b
 * Copyright 2016 Max Kaufmann (max.kaufmann@gmail.com)
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
```
