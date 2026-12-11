# Active engineering checkpoint

Task: Show recipients the attribution from the preserved ZIP tied to their map.
Status: accepted
Starting revision: Spark e3661389 and Forerunner 8d9fbadd37.
Latest verified revision: Native archive round trip, focused Play browser workflow, TypeScript, production frontend and Windows desktop cargo check passed.
Next action: Find a privately shareable matched package and verify host and guest reach the same native match through the existing invitation handoff. Continue independent dependency notices and safe update work while that gate is unavailable.

## Acceptance

Open a shared map and view the sender’s credits from its preserved ZIP. Map and archive hashes must match, credit text must match its recorded checksum, and rejecting a replacement must clear the previous map and its credits.

## Verified milestones

- The native archive test wrote a ZIP with Spark’s share writer, imported it and recovered the exact credits for the matching map. Different map hashes or folders yielded no result. A different archive hash was refused. Both ZIPs stayed byte-identical.
- The focused Play test verified the reviewed map identity through the credits request and existing native installer calls, sender text display, rejected replacements and clearing readiness on runtime change. The Windows desktop command compiled. No new packaged desktop or game run was used for this visibility change.
- Spark 201e400a retains actual desktop ZIP install and Forerunner startup evidence for Relay Foundry 7bd16e1c. Forerunner 989b173017 separately verified private LAN door traversal on that cache. The logs establish paired gameplay on the same artifact through a LAN launch. End-to-end invitation acceptance remains open.

## Changed work

- crates/spark-core/src/archive.rs and crates/spark-core/tests/archive.rs read and verify bounded, map-matched credits using the existing ZIP format. src-tauri/src/storage_native.rs and src-tauri/src/app.rs resolve them from the exact preserved library archive.
- src/components/PlayAndServers.tsx and src/runtimeWorkbench.css show opt-in plain-text credits. tests/ui/native-contract.spec.ts exercises the recipient workflow. docs/MASTER_FEATURE_LEDGER.md records the scoped result.

## Failures and blockers

- The exact paired Relay Foundry ZIP and cache were absent from the checked evidence folders. Its logs and earlier acceptance remain available. A private matched package and two admitted native participants are needed for the invitation gate.
- Reading sender attribution leaves existing permission records intact. Carrying dependency credits through re-export, rights verification, publisher routes and physical collaboration remain open.

## Operations and safe checkpoint

Temporary test and build output was disposed. Original assets, Forerunner source and releases stayed intact.

## Deferred requests

The existing master ledger and directive records retain the open native gates across the interface, authoring, conversion, flagship maps, collaboration and distribution. Forerunner 8d9fbadd37 accepted the upper Carousel Ghost LAN derivative only. Exact Warthog and lower-ramp requirements remain open.
