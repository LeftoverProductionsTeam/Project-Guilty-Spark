# Active engineering checkpoint

Task: Slim the Asset Library header in the Level Editor.
Status: automated acceptance incomplete
Starting revision: b0aaecd6 on local master.
Latest verified revision: 5eff7c4a / Windows c69d6012. The viewport overlay, detached Outliner and Return acceptance are recorded at b0aaecd6.
Next action: Verify the thinner header on CE Blood Gulch in the Windows candidate before promoting Latest.

## Acceptance

Reduce the height and title weight of the Asset Library header. Keep its window controls reachable, with 5 px horizontal spacing. Preserve the existing Asset Library placement and reopen workflow.

## Verified milestones

- The focused browser test passed with the shorter header, lighter title, working drawer options, and the existing placement, Undo/Redo and reopen checks.

## Changed work

- src/workbenchCompact.css: slim the Asset Library header and align its options popup.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: check the title weight, header height and existing controls.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

The first browser check measured 31 px with the initial padding. Reducing vertical padding brought it below 30 px and the focused test passed. Windows acceptance is pending.

## Operations and safe checkpoint

Use one owned Windows candidate and preserve the update helper during promotion. Local commits only.

## Deferred requests

Native relocation coverage for additional map formats remains separate.
