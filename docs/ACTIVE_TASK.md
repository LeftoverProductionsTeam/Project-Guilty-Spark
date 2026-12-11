# Active engineering checkpoint

Task: Deliver native Black Echo retry, dialogue, animation timing and boarding handoffs.
Status: awaiting human verification
Starting revision: 8476fd2a
Latest verified revision: Black Echo retry b96bcf29 and cinematic 85ece60a, both loaded by Forerunner 999178dd.
Next action: Use the private cinematic cache for normal insertion, rescue replay and co-op progression. Resume extended boarding when its source and runtime gates can be met.

## Acceptance

The existing Forerunner integration contract carries both solo CE609 files, exact cache and resource digests, the objective trigger, the cue order and the acceptance limits. Both variants use the same native be_native@ce slot.

## Verified milestones

- Black Echo retry b96bcf29 loaded in the native menu flow. Invader independently read back the safe checkpoint and delayed revert, and compared 42 unrelated declarations.
- Cinematic 85ece60a used recorded Advance dialogue, two authored camera points and the 39-tick stock Marine signal clip. The private diagnostic set insertion prerequisites, measured the animation through zero, recorded native dialogue at mixer frame 90,240 and returned to first person. Deliberate rescue failure restored the living Marine.
- Windows desktop Build for Chupathingy recovered one source module, reopened the evaluated compile, preserved all script signatures, and reproduced the unchanged parent byte-for-byte at bce7a0a3. HaloScript smoke and 39 focused Mission/HUD unit checks passed.
- HUD readback on stock Blood Gulch found native shield meter minimum, maximum, empty and flash colors. In the prior accepted 640 × 480 render the shield interior at y=46 sampled RGB 85/167/255, 81/160/255, 76/152/248 and 73/145/238. The editor still shows raw artwork. Implementing stateful meter fill, tint and flash remains a separate acceptance gap.

## Changed work

- `crates/spark-core/src/build.rs` uses Invader single-tag recovery with the scenario operand.
- `scripts/test-firefight-native.mjs` adds a focused CE module recovery build to the existing desktop acceptance and uses the same command form for two native readbacks.
- `docs/MASTER_FEATURE_LEDGER.md`, this checkpoint, source manifests and Forerunner’s existing `SPARK_INTEGRATION_CONTRACT.md` record the result.

## Failures and blockers

- Ordinary insertion and post-retry objective completion were not demonstrated. The named co-op successor remains a separate earlier handoff. No successor was added here.
- Extended occupied-seat boarding needs a permission-cleared matching graph, reviewed OpenSauce authoring tools and runtime admission for that cache extension. Standard seat support remains available. The upstream implementation was reviewed without installing tools or acquiring assets.

## Operations and safe checkpoint

- Windows temp retry `GuiltySpark-BlackEcho-c10078f8-0ad/handoff/be_native.map` and cinematic `GuiltySpark-BlackEcho-Cinematic-daed6a87-198/handoff/be_native.map`, with Invader readback in both folders.
- Windows temp `GuiltySpark-BlackEcho-HandoffPlay-4a2a5803-b55/receipt.json` includes the runtime samples and points to the audio and render evidence in the same folder.
- Windows desktop source-recovery proof is in `GuiltySpark-BlackEcho-Recovery-f59d3301-746/acceptance.json`. Both Latest executables and the original Black Echo cache retained their hashes.

## Deferred requests

Leave all owner deferrals and wider HUD, cross-version, runtime and peer gates on their existing ledger rows.
