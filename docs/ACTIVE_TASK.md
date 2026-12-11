# Active engineering checkpoint

Task: Verify completion of the Black Echo rescue after checkpoint restore.
Status: automated acceptance incomplete
Starting revision: 31b11135.
Latest verified revision: Black Echo CE609 b96bcf29 restored a living Marine in an isolated Forerunner run.
Next action: Start by native Pelican insertion, compare the restored Marine's starting position and command progress against the previously verified route, and complete both sides of the rescue volume check.

## Acceptance

Ordinary insertion, a rescue checkpoint failure and restore, then the restored Marine and player reaching the authored volume and advancing the mission.

## Verified milestones

- The handoff cache and all three CE banks matched the Forerunner contract. The native ready marker confirmed b96bcf29. After controlled insertion and an induced failure, the runtime restored one living Marine.
- Workshop MCC13 a45ec56f passed ordinary infantry traversal of the doorway, arched tunnel and cavern. The exact closed-donor pistol spawned in Forerunner on CE609 8e3c52f6.

## Changed work

docs/MASTER_FEATURE_LEDGER.md records the partial retry result. The two completed workflows are in 74f6661f and 31b11135.

## Failures and blockers

The bounded observation used scripted insertion prerequisites. The Marine and player were outside be_survivors during all 12 post-restore samples. These samples leave the cause and normal-route result open. The retained source has the existing rescue command list and volume. No scenario edits were made.

## Operations and safe checkpoint

Native runtime scratch retired. The exact partial receipt is in %TEMP%/Spark-BlackEcho-RouteReview-T5C4Sk/run/receipt.json, SHA-256 766f93adbf29fb3cb7be7357466e83e4416c90fd4b581ca8a6e56d900374033c. Original assets, sealed preview.8 and Latest were preserved.

## Deferred requests

Existing owner deferrals remain in the master ledger.
