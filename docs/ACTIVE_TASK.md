# Active engineering checkpoint

Task: Make Spark's everyday buttons more compact across workspaces, drawers and menus.
Status: accepted
Starting revision: dbe10902 on local master.
Latest verified revision: 9315b6fc / Windows bb2cffa8c26c777bdfa5d9e61815ba9a2a19cce8d8ce144c8d635718a48e7ec1 installed.
Next action: Follow the integration ledger for any remaining acceptance work.

## Acceptance

Standard desktop commands use a 24 px minimum and 2 px vertical padding with 5 px horizontal spacing. Preserve readable type, keyboard navigation, multiline content, native window chrome and asset or runtime cards. Related tag buttons, actions, drawer headers, menu rows and the Runtime & Tools shelf share the compact sizing.

## Capability classification

Button routing and the workbench layout already exist. This change reduces the shared dimensions and removes oversized overrides for ordinary commands.

## Verified milestones

- TypeScript and 10 focused browser checks passed for shared buttons, narrow layouts, UI scale and the runtime shelf. The packaged Windows build passed 24 px command checks in the Inspector, viewport, Asset Library, runtime shelf, Build, Start here and Map Library. The left-aligned Tools menu was 162.5 px wide. Blood Gulch source SHA-256 matched before and after the check. Full Windows receipt is in Latest/startup.json.
- At d80489e7 the Windows Outliner passed docked and detached checks, with Forge and Scene tools relocated to the Inspector. Prior Blood Gulch gizmo and Tools menu evidence is in Latest/startup.json and checkpoint dbe10902.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/release/smoke-windows.mjs
- src/academy.css
- src/bspAssembly.css
- src/bspWorkshop.css
- src/components/communityFlow.css
- src/components/desktopSpark.css
- src/components/interfaceStudio.css
- src/components/mapTabsMenu.css
- src/components/openWork.css
- src/directorWindow.css
- src/forge.css
- src/gamesTools.css
- src/learningCenter.css
- src/libraryCompact.css
- src/onboarding.css
- src/runtimeWorkbench.css
- src/styles.css
- src/tagWorkspace.css
- src/viewport.css
- src/viewportAssets.css
- src/workbenchCompact.css
- src/workspacePanels.css
- tests/ui/native-contract.spec.ts

## Failures and blockers

Automatic MCC terrain export still requires the recorded startup UI dependency.

## Operations and safe checkpoint

Verified with one packaged Windows candidate using an isolated Blood Gulch project. Latest package and launcher hashes were verified after promotion.

## Deferred requests

Follow the existing integration ledger for additional capabilities.
