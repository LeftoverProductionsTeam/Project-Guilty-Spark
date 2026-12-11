# Active engineering checkpoint

Task: Accept three-map native asset reuse in one playable project.
Status: accepted
Starting revision: 63eb5d85
Latest verified revision: Windows desktop 353078918269 with the current CE placement build and private Forerunner run.
Next action: Resume the existing native HUD reference check and separately scoped acceptance from the master ledger.

## Acceptance

Used Asset Library to place the Timberland granite boulder, Sidewinder Ghost and Death Island pistol in one owned Blood Gulch CE project. Set separate ground-level placements near the base with Inspector. Verified Undo/Redo, Save and full app restart. The native build verified all three placements, including the pistol pickup, and passed CRC, protection and stub checks.

## Verified milestones

The recursive imports contain 8, 247 and 252 files. Compiled render readback found 94, 1,034 and 787 model triangles and 1, 3 and 2 material ranges. Independent extraction found native collision meshes for all three assets and the Ghost and pistol animation graphs with four and one clips respectively. Spark decoded the compiled Ghost entry sound. A fresh Spark library imported the ZIP and installed the matching CE cache. Forerunner rendered an offline Slayer match and logged player movement.

## Changed work

- `crates/spark-core/src/build.rs` stages the verified native dependency sets, appends only supported new placements and reads them back after the CE compile.
- `scripts/native-logic-roundtrip.mjs` and `scripts/test-workspace-lifecycle-native.mjs` exercise the existing editor, build, share and runtime workflows.
- `docs/SMART_EDIT_WORKFLOWS.md`, `docs/MASTER_FEATURE_LEDGER.md` and this checkpoint record the supported scope. Source manifests reflect the commit.

## Failures and blockers

Death Island rocket launcher extraction was rejected because two effect dependencies were unavailable. The compatible pistol completed the same workflow. CE source builds still require matching editable destination tags and reject changes to original placements. ZIP recipients need a compatible runtime and matching CE resources. The playtest covered match startup, rendering and player movement. Individual asset interaction and in-game sound playback remain separate checks.

## Operations and safe checkpoint

- Windows QA receipt under Windows temp at `GuiltySpark-ThreeMap-22e59dd0-c85/acceptance.json`. Exact compiled cache SHA-256 `7a80c4d7d5d8b8a51e9dfc6b625911fae35554aa1999c9c1a6cffd48835a8e20`.
- Local ZIP under Windows temp at `GuiltySpark-ThreeMap-22e59dd0-c85/verified-share/bloodgulch-share-7e2e5b08d7adf72c71062518.zip`. ZIP SHA-256 `54b3ea160cd4ad7b02140492468ddfe567b8905be242e47a3b98fb2421f8f639`.
- Forerunner SHA-256 `999178dd5ece3ddbe4f3caf43a98dd389a38da2afdc727466aef54fdffe092f3`. The gameplay frame and compiled asset readback are in the QA receipt and evidence folder.
- The four original caches, the CE resource maps and the existing Latest binaries retained their hashes.

## Deferred requests

Existing owner deferrals remain in the master ledger. Wider cross-edition asset compatibility and the separate three-map clipboard transfer remain open.
