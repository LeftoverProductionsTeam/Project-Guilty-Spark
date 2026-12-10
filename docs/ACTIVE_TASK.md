# Active engineering checkpoint

Task: Make Spark's everyday buttons more compact across workspaces, drawers and menus.
Status: automated acceptance incomplete
Starting revision: dbe10902 on local master.
Latest verified revision: d80489e7 / Windows dc2e2107 installed.
Next action: Verify the compact controls across representative workspaces and the packaged Windows editor, then promote.

## Acceptance

Standard desktop commands use a 24 px minimum and 2 px vertical padding with 5 px horizontal spacing. Preserve readable type, keyboard navigation, multiline content, native window chrome and asset or runtime cards. Related tag buttons, actions, drawer headers, menu rows and the Runtime & Tools shelf share the compact sizing.

## Capability classification

Button routing and the workbench layout already exist. This change reduces the shared dimensions and removes oversized overrides for ordinary commands.

## Verified milestones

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

Use focused browser coverage for menus, drawers, workspaces, fullscreen and UI scale. Verify one packaged Windows candidate with an isolated Blood Gulch project.

## Deferred requests

Follow the existing integration ledger for additional capabilities.
