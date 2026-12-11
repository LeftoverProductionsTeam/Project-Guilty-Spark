# Active engineering checkpoint

Task: Complete CE shield and health state preview inside the native HUD editor.
Status: accepted
Starting revision: 4ab8b957 continues the ca3b2197 classifications.
Latest verified revision: Windows HUD candidate 2b41395b on owned CE Blood Gulch 81764a45. Forerunner reference 999178dd.
Next action: Extend the same source-based composition to native weapon meters, then verify existing clipboard asset reuse through native compilation and interaction where the source closure permits it.

## Acceptance

The existing Tag editor canvas previews the selected CE shield or health meter using native bitmap mask and fill channels, tag colors and supported flash behavior. Preview controls leave the project draft unchanged.

## Verified milestones

- Five focused HUD tests and TypeScript passed. One Windows desktop build passed.
- On owned CE Blood Gulch, the Windows editor rendered distinct full, half, empty and flash shield states and full and depleted health states. Original composite and per-element views worked at 640 × 480 and 1280 × 720. A layout edit passed Undo, Redo, Save and reopen.
- On the same unmodified CE cache, Forerunner local Slayer rendered the stock HUD as its test vitality changed. In the sampled shield row, blue pixels decreased from 44 to 24 to 11. The game run supplies a native behavior reference.
- Prior three-donor import and creator-to-player acceptance retain their existing scopes. Original caches, CE banks and Spark Latest retain their hashes.

## Changed work

- `src/nativeHud.ts`, `src/components/HudEditor.tsx`, `src/nativeHud.test.ts` and `scripts/test-workspace-lifecycle-native.mjs`.
- Existing creator guide, master ledger summary, checkpoint and source checksum manifests. The existing final classifications were retained.

## Failures and blockers

- Stateful weapon meters, native text and number layers, broader structural editing, pixel parity and additional editions remain open.
- The Death Island rocket donor lacks two native effects in the available source closure. The verified pistol path stays available. Three-map clipboard native compilation and asset interaction remain separate acceptance.
- Forerunner traced hull contact on the Spirit’s p0 approach and completed one occupied host return. p5 and the stalled seat-2 route still need grounded clearance evidence. Black Echo’s normal insertion and authored replay remain gameplay gates. Extended boarding needs an admissible seat graph and runtime support.

## Operations and safe checkpoint

- Windows temp `Spark-HUD-Meter-Editor-46706ae854/acceptance.json` identifies the editor result; `Spark-HUD-Meter-Game-3641b661-16/receipt.json` identifies the separate stock game reference and captures.
- Local master and protected Latest remain maintained separately. No runtime source changed.

## Deferred requests

Carry forward existing owner deferrals and external acceptance gates.
