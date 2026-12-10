# Active engineering checkpoint

Task: Simplify World Outliner category controls and verify Warthog drag and drop.
Status: automated acceptance incomplete
Starting revision: 73c66102 on local master.
Latest verified revision: 73c66102 / Windows 0b745bcf, installed with the compact Asset Library and persistent Preview size.
Next action: Verify the caret, Shift-click group selection and actual Warthog preview drag in one matching Windows candidate. Promote only after both checks pass.

## Acceptance

Outliner categories use caret disclosures with no separate selection buttons. Shift-click selects matching placed objects, and Shift+Enter provides keyboard access. Drag the Warthog preview from the bottom drawer onto the real viewport, check the drop indicator, Undo/Redo, Save/reopen, and original-map hash.

## Verified milestones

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
- Native verification of the final caret build is pending. No whole-map or grouped transform work started.

## Operations and safe checkpoint

One scoped Windows release candidate, with two real desktop checks in isolated profiles. Before promotion preserve Latest's existing helper and verify matching receipts. All source commits are local.

## Deferred requests

Whole-map and grouped transformations remain the next separate task. Previous terrain, runtime and gameplay work remains in the committed checkpoint history.
