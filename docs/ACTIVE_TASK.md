# Active engineering checkpoint

Task: Overlay the Level Editor side tabs on the viewport and restore World Outliner tear-off by dragging.
Status: automated acceptance incomplete
Starting revision: 242c7087 on local master.
Latest verified revision: 3db75cfe / Windows 723077f6. Start here acceptance is recorded at 242c7087.
Next action: Rebuild incrementally in the current owned Windows output and verify detached vehicle rows before promotion.

## Acceptance

Keep the viewport beneath the side tabs. Keep the dock, float and close controls working. Drag the World Outliner to the window edge, release to detach it into a native window, and return it to the original workspace with its search intact.

## Verified milestones

- TypeScript passed. Browser checks verified the side tabs and the existing World Outliner and Asset Library flows, including canvas hit testing, in-window docking, drag cancellation and tear-off beyond the window edge.

## Changed work

- src/workspacePanels.css: viewport overlay and detach feedback.
- src/components/WorkspacePanels.tsx, src/components/World.tsx and src/components/QuickForge.tsx: anchor shortcuts to the canvas and use the existing native handoff, preserving drag cancellation.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused layout, docking and native tear-off checks.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

The overlay covers the prior Asset Library test's click at the edge of the canvas. The test now clicks clear viewport space. The first Windows run exposed a wrap in the toolbar above the viewport. The side shortcuts now use the viewport as their positioning container. The next Windows check confirmed edge detach and return. Visual review found the detached panel was still reading the main window’s closed state, leaving the object rows empty. Panel openness now reflects the active detached panel.

## Operations and safe checkpoint

Use one owned Windows build and preserve the update helper during promotion. Local commits only.

## Deferred requests

Native relocation coverage for additional map formats remains separate.
