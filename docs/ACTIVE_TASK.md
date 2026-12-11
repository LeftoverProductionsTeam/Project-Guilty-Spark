# Active engineering checkpoint

Task: Verify the exact Enhanced Zombie Apocalypse arena through both authored waves on two independent Forerunner LAN clients.
Status: accepted
Starting revision: Spark 5fe3204a and Forerunner dd2197f6bf. Reconciled through Forerunner 22e5c27de2.
Latest verified revision: MCC13 b482f817 and mode a9fc75d5 on Forerunner Win64 f0b51b57. Both clients displayed Victory and team score 400.
Next action: Verify audible melee on the existing original-pistol derivative 3de182c7, which already passed native firing and two-peer Victory.

## Acceptance

Verified two independent native MCC LAN clients with fixed authored counts of one and two original Standard zombies. Both captured living and dead samples for all three, with matching death ticks 480, 1350 and 1680. Normal host pistol input cleared the waves. Both rendered Victory and the same Mission Objectives score of 400.

## Verified milestones

- The separate original-pistol derivative 3de182c7 / ef1ce906 passed real pistol damage, both waves, shared score 400 and Victory on two LAN clients in the Forerunner handoff 22e5c27de2.
- Exact cache and receipt hashes matched. Previously accepted desktop authoring, native export and solo results stand.
- Private readback SHA-256 84f14796c9aa6d6c7affd8a0d6878d778581ddab806ba22a8bb19a042e000ef2 records both clients, actor samples and six HUD captures.

## Changed work

- Spark docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md, docs/MASTER_FEATURE_LEDGER.csv and docs/ZOMBIE_AUDIO_AND_SPAWN_EVIDENCE.md.
- Forerunner FORERUNNER_MASTER_LEDGER.md, SPARK_INTEGRATION_CONTRACT.md and TEST_EVIDENCE.md.

## Failures and blockers

- A first scratch setup needed the stock lobby map and directed loopback discovery. Early combat attempts ended in defeat during crossfire and timeout. The verified match used separate player lanes and cleared both waves.
- Physical remote-machine play, audible repaired-pistol melee audio and full legacy restoration retain separate gates.

## Operations and safe checkpoint

Private evidence is beside the existing handoff in D:/Spark Private Playtests. Reused the verified Win64 executable and existing bounded QA scratch. No map, original assets, build, runtime or release changed.

## Deferred requests

Covenant occupied departure, touchdown and bank, northern Gear use, the current Ice Fields LAN vehicle route, and combined-map patrol pickup and second Pelican boarding remain open on their own exact maps.
