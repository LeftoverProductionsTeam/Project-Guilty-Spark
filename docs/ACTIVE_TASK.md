# Active engineering checkpoint

Task: Slim the Asset Library header in the Level Editor.
Status: accepted
Starting revision: b0aaecd6 on local master.
Latest verified revision: 47d005d3 / Windows SHA-256 cff189220eed05d999e4af70d768f9027bdc2bbf8ad2b18dd183766b695d7a3f. Prior viewport overlay, detached Outliner and Return acceptance is recorded at b0aaecd6.
Next action: Resume deferred native relocation coverage when requested.

## Acceptance

Reduce the height and title weight of the Asset Library header. Keep its window controls reachable, with 5 px horizontal spacing. Preserve the existing Asset Library placement and reopen workflow.

## Verified milestones

- The focused browser test passed with the shorter header, lighter title, working drawer options, and the existing placement, Undo/Redo and reopen checks.
- Visually reviewed packaged Windows on CE Blood Gulch. The Asset Library header measured 29 px with medium title weight. The Level Editor compact layout and detached Outliner with all 28 vehicle rows and Return passed again. The installed proof is in Latest/startup.json.

## Changed work

- src/workbenchCompact.css: slim the Asset Library header and align its options popup.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: check the title weight, header height and existing controls.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

The first browser check measured 31 px with the initial padding. Reducing vertical padding brought it below 30 px and the focused test passed. The revised padding passed Windows acceptance.

## Operations and safe checkpoint

Promoted the verified Windows candidate to Latest and confirmed the existing update helper checksum. Owned output was disposed. Local commits only.

## Deferred requests

Native relocation coverage for additional map formats remains separate.
