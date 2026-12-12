# Active engineering checkpoint

Task: Integrate the playable MegaWorld Extraction sortie and preserve the standalone flagship experiences
Status: implementation incomplete
Starting revision: db430347 on local master
Latest verified revision: e7d1e447 / bbf3f4f0 compiles the integrated supply flights and loaded for both factions in Forerunner. Parent 6df47122 passed ordinary occupied Spirit seat-2 insertion, landing and field release.
Next action: Verify both Store interfaces and paid cargo delivery on e7d1e447, then complete Squad 02 objectives, occupied evacuation, banking and same-player redeployment on that pair.

## Acceptance

One 19-map MegaWorld Extraction experience with two faction bases, ordinary deployed and recalled aircraft, gear banking and redeployment, supply deliveries and native randomized encounters. Keep Black Echo and original Zombie Apocalypse separate and complete their remaining authored progression and gameplay checks.

## Verified milestones

- The exact 19-map world retains all 12 previously grounded controls, 14 native BSPs, revised lower court, two landed-insertion gates and 19 regional spawn pools.
- The banked-flight donor 9772d4b5 has byte-identical Ice Fields BSP and boulder tags and matching native field and return volumes. The 6df47122 transfer changes five home waypoints, the arrival radius, the stowed snow boulder transform and the CRC only. It keeps the native deploy, recall, hold, Pelican and supply route rows.
- Exact final-candidate Forerunner 39865788 private LAN logged Squad 02 membership, Deploy, a normal boarded Spirit at tick 1620, landed while seated at tick 2400 and field release at tick 2520. The UNSC guest remained connected in Timberland. Native objective completion and the occupied return were not exercised in that bounded run.
- Black Echo 85ece60a supersedes the earlier retry diagnostic. The exact Forerunner handoff proves ordinary guest insertion and rally-to-facility progression, plus controlled failure, checkpoint restore and the second rally. Native readback identifies the remaining authored facility fight, technology pickup, Flood, defense and settlement gates.
- Installed Classic Zombie Apocalypse remains 941c55ae. Historical restored maps verify carrier egress, damage and original gameplay on their own pins. On Win64 2d4e657d the exact installed map loaded on both private peers. Host samples tracked 75 AI, 21 damaged and 20 dead. Living carrier exit and grouping parity remain unverified.

## Changed work

- The existing compact clearance recipe reuses the validated home route on the current 19-map world.
- The existing supply-aircraft recipe integrates the previously live-tested dde3710e dispatch paths, pilots and cargo volumes into the same world. Canonical-cache readback identified the missing scripts and pilots despite existing terminal and drop-zone records.

## Failures and blockers

The Store binding now has the verified scripts, craft and pilots. The new map needs a paid-order delivery check. Prior recall evidence includes pine and structural contacts. No full sortie or post-bank reissue is verified on the new combined pair. The earlier Black Echo retry intentionally suspends banking. Clean Operation completion remains a separate run. Classic Zombie original Demo parity remains unverified, including grouping and target behavior. Two missing custom audio ranges remain absent from the supplied original bank.

## Operations and safe checkpoint

Use managed QA storage and existing native tools. Latest, original assets and sealed candidates remain untouched. No pushes or publication.

## Deferred requests

Campaign regions remain deferred for MegaWorld past 1.0. Black Echo and original Zombie Apocalypse stay separate.
