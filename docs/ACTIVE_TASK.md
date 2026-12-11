# Active engineering checkpoint

Task: Keep shared-map setup bound to the multiplayer map the player successfully opened.
Status: accepted
Starting revision: Spark c162ad37 and Forerunner 8d9fbadd37.
Latest verified revision: The new recipient regression and four adjacent browser flows passed. TypeScript and the production frontend build passed.
Next action: Verify a two-player invitation on the same privately shared cache through the existing runtime handoff. Until two licensed participants and a privately usable matched package are available, advance recipient access to the attribution already included in Spark share ZIPs.

## Acceptance

Open a multiplayer ZIP in Play. Reject a campaign or partially imported replacement without leaving the previous map available to launch. Open the intended replacement, then pass only its reviewed source hash to the native installer. Scope the ready message to the selected runtime.

## Verified milestones

- The browser regression reproduced a failed replacement leaving an enabled setup button. The fixed workflow clears that selection, reports a partial import, and sends only the successfully selected map hash and runtime to native setup. Four adjacent server, invitation and local/direct map setup checks passed.
- Retained native evidence is Spark 201e400a: desktop ae7dfc43 packaged Relay Foundry 7bd16e1c, imported ZIP 107798ca in a separate library, installed the same map bytes and started exact Forerunner eb0f19f8. This turn used the desktop IPC fixture for the selection change.
- Forerunner 8d9fbadd37 confirms an occupied upper Carousel Ghost round trip on private derivative 99627c1f / d2e0cb3a. It remains separate from exact 36d29660 Warthog and lower-ramp acceptance.

## Changed work

- src/components/PlayAndServers.tsx clears rejected imports and binds setup feedback to its runtime. tests/ui/native-contract.spec.ts covers the recipient path. docs/MASTER_FEATURE_LEDGER.md retains the native evidence, current open distribution gates and the latest traversal handoff.

## Failures and blockers

- The native ZIP handoff did not establish a two-player match through an invitation. The prior trace found LAN ports 5150/5151 in use. Exact current matched package availability and two licensed participants still need confirmation. Publisher-specific acquisition, public redistribution and physical collaboration retain their own gates.

## Operations and safe checkpoint

Temporary frontend output was disposed. The existing native archive and installation safeguards, project files, original assets and verified releases were preserved.

## Deferred requests

Keep all open interface, Level Editor, campaign, asset, rendering, Machinima, conversion, Forge/LiveLink/SparkLink, flagship map and distribution requirements in the existing master ledger and directive records. The focused acceptance above advances one requirement.
