# Active engineering checkpoint

Task: Combine Level Editor Details and Tag Editor into one Inspector with direct controls.
Status: automated acceptance incomplete
Starting revision: 0f67cdda on local master.
Latest verified revision: 60d018d5 / Windows 3fb772a8 installed. The Map Library and character changes passed Windows at dad1b3f6 and were blocked from promotion by the open user window.
Next action: Verify the combined drawer in the focused browser suite and on a populated Windows map. Promote the combined build when Latest is available.

## Acceptance

Source and QuickForge Level Editors have one hideable Inspector with Details and Shared tag views and an explicit Scene view for render settings. Tag search, related tags, save and rename actions are visible. Placed instance and shared definition edits preserve their existing source context, history, persistence and detach routes. Saved legacy drawer positions migrate to Inspector without reopening a deliberately closed drawer. Keep 5 px spacing and existing Outliner folders.

## Capability classification

Details, contextual tag editing, source validation and saved drawer layouts already exist. This work consolidates their exposure in the Level Editor and keeps the full native Tag editor available.

## Verified milestones

- TypeScript passed. In the initial browser batch, terrain details, two Outliners, native terminal review and assorted drawer controls passed. Three assertions still reflected the prior default or measured before the dock resize applied and were updated for the focused rerun.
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
