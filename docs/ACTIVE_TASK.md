# Active engineering checkpoint

Task: Keep the Asset Library usable when a remembered donor source is unavailable.
Status: accepted
Starting revision: Spark 12f764d7 and Forerunner ad97b79236.
Latest verified revision: The focused UI run passed fallback, placement from a loaded map, and automatic restoration when the donor is loaded.
Next action: Resume the next existing authoring acceptance gap after this Asset Library fix. Keep the exact-map traversal gates open.

## Acceptance

Reopen an editor with an unavailable saved donor filter. Confirm that loaded assets can still be found and placed, and that the remembered donor becomes active after it loads.

## Verified milestones

- Death Island bff59561 full-width trial requires terrain reconstruction or a newly proven landing. The center-lane LAN result on abc29c35 stands.
- Exact Ice Fields 36d29660 has 26 native landing checks and infantry passage. Occupied LAN acceptance still needs a valid regional player.
- Forerunner ad97b792 verified Defeat and normal restart on the accepted Enhanced Zombie resupply hash pair.

## Changed work

- The desktop and immersive Asset Library resolve the saved source against the loaded catalog. The UI uses All loaded sources while the donor is absent and restores that donor automatically when available.
- Four focused browser tests and TypeScript passed. The new regression reproduced the empty library before the fix. Production native dependency and placement code was reused.

## Failures and blockers

- The Death Island stock edge near (−86.069, 18.774, 93.143) is 27.0% across the lane. The 25% limit stands. A taper with fixed landings cannot resolve it.

## Operations and safe checkpoint

The bridge trial remained disposable. No replacement cache reached native compilation. Original maps and accepted releases retain their hashes. The Asset Library fix was verified in the browser-driven desktop fixture. A packaged desktop run and headset check remain separate.

## Deferred requests

Retain the Ice Fields playable spawn, full-width Death Island landing, merged Timberland road and dependent aircraft acceptance gates in the existing seam report.
