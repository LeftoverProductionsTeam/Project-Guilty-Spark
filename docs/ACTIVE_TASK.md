# Active engineering checkpoint

Task: Verify whole-timeline native camera playback timing.
Status: accepted
Starting revision: c963a061.
Latest verified revision: MCC13 Blood Gulch 018d93a9 in Forerunner 999178dd.
Next action: Use the exact Forerunner seat-2 apron exit and east approach evidence to review foot support to the upper Covenant Deploy on 43877414.

## Acceptance

Whole timelines and matching named takes now share outgoing-key durations, cut timing and the final hold. Fixed camera selection is unchanged.

## Verified milestones

- Four focused Rust tests passed. The existing owned CE Blood Gulch fixture compiled the whole timeline to MCC13 through Invader.
- Forerunner recorded four intermediate positions at ticks 120–210 during the first interval. The camera held the final key through tick 900 and returned to the player by tick 930. The original cache SHA remained 81764a45.
- Verified Share ZIP attribution and native LiveLink process recovery are in c963a061 and d7e567d2.

## Changed work

crates/spark-core/src/engine_machinima.rs reuses one native sequence generator for named takes and whole timelines. Its compiler fixture exports the exact authored poses for runtime verification.

## Failures and blockers

The initial runtime assertion expected script print markers in the game log. The markers were absent. The independently checked native pose samples establish transition, hold and return to the player. HUD state and timed native actor and dialogue cues remain separate.

## Operations and safe checkpoint

Owned test outputs retired. Timing receipt is in %TEMP%/Spark-WholeTake-XvmxTg/verified-playback.json. Original assets, Latest and sealed preview.8 were preserved.

## Deferred requests

Existing owner deferrals remain in the master ledger.
