# Release candidates and public downloads

The current public Windows preview is [v0.4.1-preview.5](https://github.com/LeftoverProductionsTeam/Project-Guilty-Spark/releases/tag/v0.4.1-preview.5), built November10 from d832af36cb55ecd55d6c0730c24c13f90594424c. Installer, portable, source, manifest and checksums pass independent anonymous download verification. [Exact candidate evidence](RELEASE_CANDIDATE_20261108.md). C49 and earlier candidates remain separate; later master commits are not retroactively included. Clean-machine Windows, hosted-runner, upgrades and Linux/macOS acceptance remain open. Future releases continue through the owner-approved process below.

Use [GitHub Releases](https://github.com/LeftoverProductionsTeam/Project-Guilty-Spark/releases) for public application downloads. Actions artifacts are temporary build outputs; they do not appear as Release assets automatically. Existing `alpha` and `Preview` history must remain unchanged.

The manually triggered workflow is [`.github/workflows/release.yml`](../.github/workflows/release.yml), **Release candidate (build or draft)**. Normal CI remains unchanged. There is no required PR, direct-master restriction, force push or repository ruleset modification in this workflow.

## Owner procedure

1. Stage the reviewed source, refresh and stage both source checksum manifests as described below, then commit and push local master normally. Select an **exact full pushed commit** containing the release scripts; it must be an ancestor of remote master. Packaging refuses an uncommitted source tree or inconsistent frontend/Cargo/Tauri/lock versions.
2. Open Actions → Release candidate (build or draft) → Run workflow. Supply the full source commit and a **new** preview number. Leave **Prepare draft** off for a build-only trial. Linux is optional and defaults off.
3. After the build-only run passes, rerun with **Prepare draft** on and an unused preview number. The Windows job always runs its gates again. If Linux was requested and fails, its job remains visibly failed; the verified Windows draft can still proceed without Linux assets.
4. Inspect the private draft linked from the workflow summary. The publication job uploads actual Release assets, downloads every attached asset again through the authenticated GitHub API and checks its size/SHA-256. The manifest identifies the exact version, source commit/tree, workflow run and acceptance receipts. A successful upload alone is insufficient.
5. Review the notes and actual downloads. **Publish the draft yourself only after approval.** No workflow or script here publishes a release, edits an existing release/tag, replaces an asset or changes repository rules. If GitHub refuses a tag or permission, retain its actual error and resolve it through the normal owner process.
6. After publication, confirm an anonymous visitor can download the installer:

```powershell
node scripts/release/verify-public.mjs v0.4.1-preview.2 FULL_SOURCE_COMMIT "$releaseRoot/public-download-receipt.json"
```

This read-only check refuses a draft, missing Windows installer/portable package, wrong commit, mismatched hashes or unverified extra assets. Public distribution is complete only when this succeeds against an approved public release. Draft downloads require repository write access and are not yet public distribution.

## Windows acceptance

The official pinned Tauri action builds an actual x64 application and NSIS installer. The NSIS bootstrap executable can itself be x86. Tauri embeds an `NSS` bundle marker in the installed application and restores `UNK` in the standalone build. Acceptance requires exactly that three-byte rewrite at the single complete Tauri marker; every other executable byte must match. Portable and installed hashes are recorded separately, and both applications must pass native startup. See [Tauri's bundle marker source](https://github.com/tauri-apps/tauri/blob/dev/crates/tauri-utils/src/platform.rs). NSIS installation runs in a fresh owned test directory and refuses to overwrite an existing Spark installation or shortcut.

The release ZIP contains only `GuiltySpark.exe`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `README.txt` and `BUILD_INFO.json`. The frontend is embedded in the application. The packager refuses new configured sidecars/resources until their explicit portable handling is added, rather than silently shipping incomplete files. The portable ZIP does not install WebView2. The NSIS package's standard WebView2 dependency route remains disclosed; the application does not include Halo/Steamworks/tool SDK content.

Required acceptance: the real extracted portable app starts with a fresh library, returns native bootstrap/version responses and finishes loading its initial workspace; a shell stuck at “Loading workspace” cannot pass. Its embedded frontend bytes match the build. The actual NSIS package installs, its payload passes the exact marker-aware comparison, and that installed app also reaches its initial workspace. Extra edits, missing/duplicate markers and an unchanged portable executable substituted for the installed payload are rejected. A local installation test is distinguished from a fresh hosted runner or independently tested end-user machine.

`scripts/release/install-windows.ps1 -Repair` checks same-version repair on an existing owned test install. It verifies the exact installer and executable, removes one disposable copy of the installed notices, then runs the installer and checks that the notices and executable match. To check project preservation, run `recheck-windows.mjs` before and after repair with `SPARK_INSTALL_TEST_PROJECT_MAP` set to an owned map. Pass `SPARK_INSTALL_TEST_PROJECT_ID` from the first startup receipt to the second run. Compare the saved descriptor hashes and retain that evidence separately from clean-machine and cross-version upgrade acceptance.

The test gate runs the complete Rust workspace with `--locked`, TypeScript, frontend tests, all offline checks, browser regressions (including focused cross-project Ctrl+S), diagnostic tests and release-pipeline tests. Release browser checks start their own strict loopback server on a free port; they never reuse another checkout's running preview. Browser screenshots stay inside that run's fresh evidence directory, so a test cannot overwrite historical continuation images. Native Halo/compiler tests requiring privately owned data retain their separate evidence and are not simulated by generic hosted runners.

Public candidate names:

```text
Project_Guilty_Spark_0.4.1_windows_x64_Setup.exe
Project_Guilty_Spark_0.4.1_windows_x64_Portable.zip
Project_Guilty_Spark_0.4.1_windows_x64_manifest.json
Project_Guilty_Spark_0.4.1_COMMITPREFIX_Source.zip
SHA256SUMS-windows-x64.txt
```

The source archive is generated from committed Git blobs, checks its archive identity/CRC and rejects private/generated directories, native game payloads, executable tools and credential filenames. Both source checksum manifests must agree, cover every other archived source file exactly once and match the committed bytes. Windows line-ending normalization must be accounted for before generating these checksums. Native test libraries, archives of owned test data and local secrets never enter this public asset list.

## Linux acceptance and limits

Linux uses Ubuntu 22.04 x64, WebKitGTK 4.1, GTK/AppIndicator, OpenSSL and the standard Tauri packaging dependencies. The AppImage includes the media framework; Debian declares its package dependencies. The build host sets the minimum glibc baseline (2.35 for this runner).

The packager requires genuine x64 ELF/type-2 AppImage headers and a valid Debian archive with an amd64 control record and the exact application payload, accounting only for Tauri's `APP` and `DEB` bundle markers. The extracted AppImage and Debian executables have separate checked identities. It launches the actual AppImage using its extraction/run mode where FUSE is unavailable, and independently launches the Debian executable extracted by `dpkg-deb`. Both use a real Tauri driver, native IPC and visible frontend under Xvfb. No sandbox disabling or renamed Windows binaries are used. Native Linux compilation/startup is **pending until this runner actually passes**; local Windows validation cannot establish it.

Editor startup is not Halo gameplay acceptance. MCC/CE/OpenCE/Chupathingy process hooks, Windows PE tool discovery/browser handoffs, Steam bridge, hosting and proprietary editing-kit execution remain Windows-specific or independently unverified on Linux. No Wine/Proton offsets are guessed. Existing explicit unsupported routes remain visible. Linux failure does not block a verified Windows preview.

## Prepare committed source checksums

The source ZIP must match the selected commit byte for byte. Refresh the two existing checksum lists after staging all reviewed source changes, before the release commit:

```powershell
node scripts/package-source.mjs --manifests-only
git add SOURCE_SHA256SUMS.txt SOURCE_MANIFEST_SHA256.txt
```

This mode hashes staged Git blobs in bounded batches, preserving binary bytes and Git-normalized text. It writes only the two lists and creates no archive or source copy. It does not stage or commit source automatically. Commit the reviewed source and lists together. Set SPARK_RELEASE_PYTHON to an installed Python3.11+ executable if Python is not on PATH.

The first existing release gate also runs `node scripts/package-source.mjs --check-manifests`'s equivalent check. Stale metadata, unmerged/linked source, forbidden game data, collisions and oversized inputs fail before compilation. The final archive still verifies both complete checksum lists, committed blob equality and CRC; none of those checks is relaxed. The older source-review ZIP mode is separate from exact-commit release packaging.

## Local packaging

Use Python 3.11+ and the existing locked Node/Rust toolchains. From a clean committed source checkout:

```powershell
$releaseRoot = Join-Path $env:TEMP 'GuiltySpark-Release-0.4.1-preview.2'
if (Test-Path -LiteralPath $releaseRoot) { throw 'Choose a fresh release directory; preserve the previous candidate.' }
New-Item -ItemType Directory -Path $releaseRoot | Out-Null
node scripts/release/gates.mjs FULL_COMMIT "$releaseRoot/gates-windows"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node scripts/desktop.mjs build --bundles nsis --export-to "$releaseRoot/build" -- --locked
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
python -B scripts/release/package.py stage --commit FULL_COMMIT --preview 2 --platform windows-x64 --build-root "$releaseRoot/build" --output "$releaseRoot/windows-x64"
```

Then follow the workflow's extraction, native startup and NSIS installation steps. Only after their exact receipts pass does `package.py seal` create a verified manifest and checksums. `package.py verify` checks the complete final directory. `candidate.json` alone is explicitly unaccepted staging metadata.

Authenticated draft preparation uses `GITHUB_TOKEN` only in the upload job with `contents: write`; build/test jobs have `contents: read`. No token is embedded or printed. Local owners can attach a sealed candidate through GitHub's draft-release UI if automation access is unavailable. Never upload a whole `.local` or `target` directory.

Implementation references: [official Tauri action](https://github.com/tauri-apps/tauri-action), [Tauri distribution](https://v2.tauri.app/distribute/pipelines/github/), [native WebDriver CI](https://v2.tauri.app/develop/tests/webdriver/ci/), [GitHub Releases API](https://docs.github.com/en/rest/releases/releases).
