# Active engineering checkpoint

Task: Fill the bottom workspace row with the docked Asset Library.
Status: automated acceptance incomplete
Starting revision: f3c911e2 on local master.
Latest verified revision: b288af80 / Windows 93e28d5f installed.
Next action: Verify the dock width in focused browser tests and the Windows Xbox Rat Race check.

## Acceptance

The bottom Asset Library fills the available width at narrow and desktop sizes. Preserve the compact toolbar, preview sizing, saved positions and visibility.

## Verified milestones

- The Asset Library and docking are implemented and verified. A shared panel width cap at 1280 px and below left an empty area beside the bottom drawer. The width override applies only to the bottom-docked Asset Library.
- The Level Editor title and toolbar passed native acceptance at f3c911e2. That checkpoint also references the verified viewport texture fix.

## Changed work

- src/workspacePanels.css
- tests/ui/native-contract.spec.ts
- scripts/release/smoke-windows.mjs
- docs/ACTIVE_TASK.md

## Failures and blockers

Native acceptance pending.

## Operations and safe checkpoint

Use a single bounded desktop build and reuse the existing Rat Race smoke. Compare the drawer against its dock at desktop width and at 800 px.

## Deferred requests

Follow the existing integration ledger. Automatic MCC terrain export still requires the recorded startup UI dependency.
