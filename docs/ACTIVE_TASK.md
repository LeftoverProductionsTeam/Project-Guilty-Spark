# Active engineering checkpoint

Task: Remove the ball from the BSP surface translation gizmo.
Status: automated acceptance incomplete
Starting revision: 890a4859 on local master.
Latest verified revision: a85934ce / Windows 47d90d59 installed.
Next action: Verify the axis-only BSP pivot, edge movement and Undo on Windows. Promote the verified build.

## Acceptance

The BSP surface gizmo shows its translate handles without the passive pivot ball. The selected edge and face outlines remain visible. Selectable tunnel route points and read-only vertex markers remain available.

## Capability classification

The translation gizmo and BSP editing are implemented. This change removes a decorative marker that duplicated the active surface gizmo pivot.

## Verified milestones

- At a85934ce, Windows verified the left-aligned Tools menu at 162.47 px with its 5 px spacing, and reopened the World Outliner on Blood Gulch. The verified build is installed in Latest. Earlier Outliner and status bar evidence remains in the release receipt.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/components/BspSourceHandles.tsx
- src/components/World.tsx
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Use the existing camera and gizmo telemetry and a disposable project on a preserved map. Verify the original source hash.

## Deferred requests

Follow the existing product ledger for remaining integrations.
