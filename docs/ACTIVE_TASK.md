# Active engineering checkpoint

Task: Overlay the Level Editor side tabs on the viewport and restore World Outliner tear-off by dragging.
Status: accepted
Starting revision: 242c7087 on local master.
Latest verified revision: 5eff7c4a / Windows SHA-256 c69d60129cd4afbf1734cd405c378f652295fb8b76d0576cedde629fd744ec2e. Start here acceptance is recorded at 242c7087.
Next action: Resume deferred native relocation coverage when requested.

## Acceptance

Keep the viewport beneath the side tabs. Keep the dock, float and close controls working. Drag the World Outliner to the window edge, release to detach it into a native window, and return it to the original workspace with its search intact.

## Verified milestones

- TypeScript and six focused browser tests passed. Browser checks verified the side tabs and the existing World Outliner and Asset Library flows, including canvas hit testing, in-window docking, drag cancellation and tear-off beyond the window edge.
- In packaged Windows, verified the tab overlay on CE Blood Gulch, a separately opened Outliner window from an edge drag, retained search, all 28 vehicle rows and return to the original workspace. Inspected both desktop captures and confirmed the original cache SHA-256 matched. The installed receipt is in Latest/startup.json.

## Changed work

- src/workspacePanels.css: viewport overlay and detach feedback.
- src/components/WorkspacePanels.tsx, src/components/World.tsx and src/components/QuickForge.tsx: anchor shortcuts to the canvas and use the existing native handoff, preserving drag cancellation.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused layout, docking and native tear-off checks.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

The overlay covers the prior Asset Library test's click at the edge of the canvas. The test now clicks clear viewport space. The first Windows run exposed a wrap in the toolbar above the viewport. The side shortcuts now use the viewport as their positioning container. The next Windows check confirmed edge detach and return. Visual review found the detached panel was still reading the main window’s closed state, leaving the object rows empty. Panel openness now reflects the active detached panel, and the vehicle list passed the Windows recheck. The dock sizing fixture now starts with a saved closed right dock and uses reduced motion so it measures settled canvas widths.

## Operations and safe checkpoint

Latest contains the exact verified Windows build. The update helper checksum matched after promotion and both owned build outputs were disposed. Local commits only.

## Deferred requests

Native relocation coverage for additional map formats remains separate.
