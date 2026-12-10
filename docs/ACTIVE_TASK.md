# Active engineering checkpoint

Task: Simplify World Outliner category controls and verify Warthog drag and drop.
Status: accepted
Starting revision: 73c66102 on local master.
Latest verified revision: ca07403f07d373379fe780410818ffc39a4f40b0 / Windows 2797424e6a5540440e05492c29d61010692f48e1b9de26d94995287540b074d4. Installed in Latest with its matched desktop receipts.
Next action: Begin whole-map and grouped transformations as a separate task when requested.

## Acceptance

Outliner categories use caret disclosures with no separate selection buttons. Shift-click selects matching placed objects, and Shift+Enter provides keyboard access. Drag the Warthog preview from the bottom drawer onto the real viewport, check the drop indicator, Undo/Redo, Save/reopen, and original-map hash.

## Verified milestones

- Final desktop ca07403f passed both unmocked Windows checks on CE Blood Gulch. Edge toggles, carets, Shift-click vehicle group, viewport selection, camera focus, Details edit and Undo, shared tag access and the saved layout all passed. Real Warthog preview drag increased scene count 186 to 187 after 36310 ms in this isolated first-import run, then passed Undo/Redo, Save/reopen and persisted the preview size. Latest/startup.json holds the matching evidence. The source cache hash stayed identical.

- Installed 73c66102: six Asset Library browser regressions and unmocked native CE Blood Gulch search, placement, Undo/Redo/Save/reopen, 48-to-160 pixel preview scaling and saved size. Preview size and the compact toolbar are live in Latest.
- Exact installed 73c66102 also passed a second desktop check starting with a real pointer drag on the Warthog preview. The viewport target appeared, scene count rose 186 to 187, and Undo/Redo, Save/reopen and preview preference persisted. Original CE cache SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c was unchanged.
- Five focused browser checks on follow-up source passed: source/QuickForge Outliner category selection and focus, compact preview persistence, placement and drag/cancel, and native dependency error disclosure and retry. TypeScript passed.
- 18cd58be / 381c4e7d previously passed native Outliner, edge drawers and Details, including native viewport selection, framing, layout reopen, instance edit/Undo and shared tag access.

## Changed work

- src/components/OutlinerGroup.tsx, World.tsx, QuickForge.tsx and src/workspacePanels.css: caret category rows, Shift-click group selection and keyboard equivalent. Existing map identities, scopes and selection state are reused.
- src/components/ViewportAssetLibrary.tsx and src/viewportAssets.css: drag affordance and visible, expandable native placement error. World.tsx and QuickForge.tsx distinguish valid release from dragging outside the viewport.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused category, error feedback and real Warthog drag checks. docs/ACTIVE_TASK.md records the handoff.

## Failures and blockers

- Asset dependency import is a separate step after dragging. Earlier unconfigured MCC Blood Gulch Warthog import reached the sound resource picker because its existing native reader required sounds.map. No native validators or resource eligibility changes in this pass.
- No whole-map or grouped transform work started.

## Operations and safe checkpoint

One scoped Windows release candidate passed both checks and was promoted. Latest's existing helper matched its original hash after promotion. Build and test scratch used the existing owner and cleanup wrapper. All source commits are local.

## Deferred requests

Whole-map and grouped transformations remain the next separate task. Previous terrain, runtime and gameplay work remains in the committed checkpoint history.
