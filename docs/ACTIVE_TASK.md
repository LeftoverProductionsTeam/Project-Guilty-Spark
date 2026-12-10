# Active engineering checkpoint

Task: Combine Level Editor Details and Tag Editor, and expose Start here sections.
Status: automated acceptance incomplete
Starting revision: 0f67cdda on local master.
Latest verified revision: 60d018d5 / Windows 3fb772a8 installed. The Map Library and character changes passed Windows at dad1b3f6 and were blocked from promotion by the open user window.
Next action: Verify the latest candidate on Windows with Blood Gulch and native first-run setup. Promote after the current Latest window closes.

## Acceptance

Source and QuickForge Level Editors have one hideable Inspector with Details and Shared tag views and an explicit Scene view for render settings. Tag search, related tags, save and rename actions are visible. Placed instance and shared definition edits preserve their existing source context, history, persistence and detach routes. Saved legacy drawer positions migrate to Inspector without reopening a deliberately closed drawer. Keep 5 px spacing and existing Outliner folders. Start here directly shows guided paths, legacy targets and setup storage controls.

## Capability classification

Details, contextual tag editing, source validation and saved drawer layouts already exist. This work consolidates their exposure in the Level Editor and keeps the full native Tag editor available. Existing onboarding steps and guided paths are implemented. This work makes their sections directly visible.

## Verified milestones

- TypeScript and six layout/detach unit tests passed. Fifteen focused browser cases passed across the fixture run and corrected selector rerun, including tag history, donor-source routing, terrain and drawers. The first Windows Inspector run saved the real Blood Gulch tag edit on disk after the short polling window. Native save/reopen is being rechecked with a bounded disk and IPC readback.
- The preceding Map Library layout, stable Spark tracking and Johnson's MCC standing idle were verified on Windows with four existing maps. Promotion was blocked by the user-owned window. See checkpoint commit 0f67cdda.
- The compact BSP footer and native Blood Gulch CE609 relocation and Wizard material export evidence are preserved in checkpoint 02530d2c.

## Changed work

- docs/ACTIVE_TASK.md
- scripts/native-logic-roundtrip.mjs
- scripts/release/smoke-windows.mjs
- scripts/test-native-functionality.mjs
- scripts/test-native-tag-drawer.mjs
- scripts/test-smart-edit-native.mjs
- scripts/test-viewport-workflow-native.mjs
- src/components/GettingStarted.tsx
- src/components/StartupSetup.tsx
- src/onboarding.css
- src/components/EnvironmentControls.tsx
- src/components/LevelInspector.tsx
- src/components/MapExport.tsx
- src/components/NativeTagOperations.tsx
- src/components/QuickForge.tsx
- src/components/RenderFeatures.tsx
- src/components/SmartEditPanel.tsx
- src/components/TagRenamePanel.tsx
- src/components/ViewportTags.tsx
- src/components/VisibilityZones.tsx
- src/components/WorkspacePanels.tsx
- src/components/World.tsx
- src/detachedPanels.test.ts
- src/detachedPanels.ts
- src/viewportAssets.css
- src/workbenchCompact.css
- src/workspaceLayout.test.ts
- src/workspaceLayout.ts
- tests/ui/native-contract.spec.ts

## Failures and blockers

Latest remains in use by the existing application window. Automatic MCC terrain export still requires the previously recorded startup UI dependency.

## Operations and safe checkpoint

Use the existing owned Windows QA workspace, staged source maps, scoped native smoke and protected Latest updater.

## Deferred requests

Follow the existing ledger and integration contract for future material and Asset Editor entry points and runtime capabilities.
