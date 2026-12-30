import copy
import importlib.util
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('release_package', Path(__file__).with_name('package.py'))
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)


def pe(machine, nsis=False):
    data = bytearray(53000 if nsis else 128)
    data[:2] = b'MZ'
    struct.pack_into('<I', data, 60, 64)
    data[64:68] = b'PE\0\0'
    struct.pack_into('<H', data, 68, machine)
    if nsis:
        data[52744:52756] = b'NullsoftInst'
    return data


class PackageAcceptance(unittest.TestCase):
    """Synthetic packaging tests, never native application or gameplay evidence."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.repo = self.root / 'repo'
        self.repo.mkdir()
        self.run_git('init', '-q')
        for file, data in {
            '.gitattributes': '* text=auto eol=lf\n',
            '.gitignore': 'target/\n',
            'package.json': '{"version":"0.4.1"}',
            'src-tauri/tauri.conf.json': '{"version":"0.4.1","bundle":{"targets":["nsis"]}}',
            'Cargo.toml': '[workspace.package]\nversion="0.4.1"\n',
            'Cargo.lock': '\n'.join(f'[[package]]\nname="{n}"\nversion="0.4.1"\n' for n in
                                     ['guilty-spark', 'spark-core', 'spark-steam-bridge']),
            'LICENSE': 'Synthetic packaging test license',
            'THIRD_PARTY_NOTICES.md': 'Synthetic packaging test notices',
            'CONTRIBUTORS.md': 'Synthetic contributor record',
            'COMMUNITY_CREDITS.md': 'Synthetic historical credits',
            'src/app.txt': 'Original source stays available',
        }.items():
            destination = self.repo / file
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_text(data)
        self.run_git('add', '.')
        # Hash staged Git bytes: .gitattributes may normalize Windows line endings.
        names = self.run_git('ls-files').splitlines()
        sums = ''.join(package.sha(self.run_git('show', ':' + name).encode()) + '  ' + name + '\n'
                       for name in sorted(names))
        for name in ['SOURCE_SHA256SUMS.txt', 'SOURCE_MANIFEST_SHA256.txt']:
            (self.repo / name).write_text(sums, newline='\n')
        self.run_git('add', '.')
        self.run_git('-c', 'user.name=Release Test', '-c', 'user.email=release-test@example.invalid',
                     'commit', '-qm', 'Synthetic packaging fixture')
        self.commit = self.run_git('rev-parse', 'HEAD').strip()
        self.binary = self.repo / 'target/release/GuiltySpark.exe'
        self.binary.parent.mkdir(parents=True)
        self.binary.write_bytes(pe(0x8664))
        self.binary.write_bytes(self.binary.read_bytes() + package.BUNDLE_MARKER + b'UNK')
        setup = self.repo / 'target/release/bundle/nsis/Project Guilty Spark_0.4.1_x64-setup.exe'
        setup.parent.mkdir(parents=True)
        setup.write_bytes(pe(0x14c, True))
        self.output = self.root / 'output'

    def tearDown(self):
        # Git creates read-only object files on Windows; tests own this entire temporary repository.
        import stat
        for directory, _, files in os.walk(self.root):
            for name in files:
                os.chmod(Path(directory) / name, stat.S_IWRITE | stat.S_IREAD)
        self.temp.cleanup()

    def run_git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.DEVNULL).decode()

    def stage(self):
        return package.stage(self.repo, self.commit, 1, 'windows-x64', self.output)

    def test_staging_is_not_acceptance_and_portable_keeps_exact_app(self):
        manifest = self.stage()
        self.assertFalse(manifest['verification']['complete'])
        self.assertEqual(
            manifest['creditHashes']['CONTRIBUTORS.md'],
            package.sha((self.repo / 'CONTRIBUTORS.md').read_bytes()),
        )
        self.assertEqual(manifest['executableSha256'], package.sha(self.binary.read_bytes()))
        package.verify_artifacts(self.output, manifest)
        with self.assertRaises(ValueError):
            package.verify(self.output)

    def test_external_owned_build_export_can_be_packaged_without_repo_target(self):
        exported = self.root / 'explicit-build-export'
        (self.repo / 'target/release').rename(exported)
        manifest = package.stage(self.repo, self.commit, 1, 'windows-x64', self.output, exported)
        package.verify_artifacts(self.output, manifest)
        self.assertEqual(manifest['executableSha256'], package.sha((exported / 'GuiltySpark.exe').read_bytes()))
        self.assertFalse((self.repo / 'target/release').exists())

    def test_dirty_or_wrong_commit_and_stale_versions_refuse_packaging(self):
        with self.assertRaisesRegex(ValueError, 'differs'):
            package.source_info(self.repo, 'a' * 40, 1)
        (self.repo / 'src/app.txt').write_text('Unsaved work')
        with self.assertRaisesRegex(ValueError, 'Commit all'):
            self.stage()
        self.assertFalse(self.output.exists())

    def test_private_paths_and_game_payloads_are_not_source_assets(self):
        for name in ['.local/private.txt', 'src/a.map', 'public/halo.dll', '../secret',
                     'D:/private', 'src\\secret', '.env', 'docs/private.pem', 'other/map.bin']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                package.public_source_path(name)

    def test_configured_portable_resources_match_the_packaged_paths(self):
        file = self.repo / 'src-tauri/tauri.conf.json'
        resources = {f'../{name}': name for name in package.PORTABLE_RESOURCES}
        for destination, accepted in [('LICENSE', True), ('subfolder/LICENSE', False)]:
            resources['../LICENSE'] = destination
            file.write_text(json.dumps({'version': '0.4.1', 'bundle': {'resources': resources}}))
            self.run_git('add', '.')
            self.run_git('-c', 'user.name=Release Test', '-c', 'user.email=release-test@example.invalid',
                         'commit', '-qm', 'Configure resource destinations')
            self.commit = self.run_git('rev-parse', 'HEAD').strip()
            if accepted:
                self.assertEqual(package.source_info(self.repo, self.commit, 1)['applicationVersion'], '0.4.1')
            else:
                with self.assertRaisesRegex(ValueError, 'configured resources'):
                    package.source_info(self.repo, self.commit, 1)

    def test_configured_sidecars_cannot_silently_go_missing(self):
        file = self.repo / 'src-tauri/tauri.conf.json'
        file.write_text('{"version":"0.4.1","bundle":{"externalBin":["missing"]}}')
        self.run_git('add', '.')
        self.run_git('-c', 'user.name=Release Test', '-c', 'user.email=release-test@example.invalid',
                     'commit', '-qm', 'Require sidecar')
        self.commit = self.run_git('rev-parse', 'HEAD').strip()
        with self.assertRaisesRegex(ValueError, 'sidecars'):
            self.stage()

    def test_source_archive_rejects_stale_committed_checksum_manifests(self):
        (self.repo / 'src/app.txt').write_text('Changed source without updating checksums')
        self.run_git('add', '.')
        self.run_git('-c', 'user.name=Release Test', '-c', 'user.email=release-test@example.invalid',
                     'commit', '-qm', 'Stale checksum fixture')
        self.commit = self.run_git('rev-parse', 'HEAD').strip()
        with self.assertRaisesRegex(ValueError, 'Committed source checksum mismatch'):
            self.stage()

    def test_corrupt_missing_renamed_or_changed_assets_fail_integrity(self):
        manifest = self.stage()
        first = self.output / manifest['artifacts'][0]['file']
        first.write_bytes(first.read_bytes()[:-1])
        with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
            package.verify_artifacts(self.output, manifest)

    def test_x86_application_and_fake_linux_are_refused(self):
        self.binary.write_bytes(pe(0x14c))
        with self.assertRaisesRegex(ValueError, 'x64'):
            self.stage()
        with self.assertRaisesRegex(ValueError, 'Linux x64 ELF'):
            package.elf_x64(pe(0x8664))

    def test_nsis_marker_is_the_only_permitted_payload_difference(self):
        app = self.binary.read_bytes()
        installed = self.root / 'installed.exe'
        installed.write_bytes(package.nsis_payload(app))
        receipt = package.windows_payload(self.binary, installed)
        self.assertEqual(receipt['rewrittenBytes'], 3)
        self.assertNotEqual(receipt['portableExecutableSha256'], receipt['installedExecutableSha256'])
        for bad in [app, package.nsis_payload(app) + b'extra',
                    package.nsis_payload(app).replace(b'MZ', b'NZ', 1)]:
            installed.write_bytes(bad)
            with self.assertRaisesRegex(ValueError, 'beyond the exact'):
                package.windows_payload(self.binary, installed)
        for bad in [app + package.BUNDLE_MARKER + b'UNK', app.replace(b'UNK', b'BAD')]:
            with self.assertRaisesRegex(ValueError, 'ambiguous'):
                package.nsis_payload(bad)

    def test_linux_bundle_identity_preserves_every_other_byte(self):
        app = b'Synthetic ELF payload' + package.BUNDLE_MARKER + b'UNK' + b'end'
        for kind in [b'DEB', b'APP']:
            bundled = package.bundle_payload(app, kind)
            self.assertEqual(bundled.replace(package.BUNDLE_MARKER + kind,
                                             package.BUNDLE_MARKER + b'UNK'), app)
        with self.assertRaisesRegex(ValueError, 'Unknown bundle kind'):
            package.bundle_payload(app, b'BAD')

    def test_seal_requires_all_gates_and_exact_native_and_installed_hashes(self):
        manifest = self.stage()
        gates = {'sourceCommit': self.commit, 'platform': 'windows-x64', 'complete': True,
                 'gates': [{'id': name, 'exitCode': 0} for name in package.GATES]}
        startup = {'sourceCommit': self.commit, 'applicationVersion': '0.4.1',
                   'executableSha256': manifest['executableSha256'], 'complete': True, 'mockedIpc': False,
                   'workspaceReady': True}
        install = {'complete': True, 'installerSha256': manifest['artifacts'][0]['sha256'],
                   'portableExecutableSha256': manifest['executableSha256'],
                   'installedExecutableSha256': manifest['installedExecutableSha256'],
                   'bundleMarkerRewrite': 'UNK-to-NSS', 'rewrittenBytes': 3,
                   'otherPayloadBytesIdentical': True}
        installed_startup = {**startup, 'executableSha256': manifest['installedExecutableSha256']}
        for name, value in [('gates', gates), ('startup', startup), ('install', install),
                            ('installed-startup', installed_startup)]:
            (self.root / (name + '.json')).write_text(json.dumps(value))
        with self.assertRaisesRegex(ValueError, 'installation'):
            package.seal(self.output, self.root / 'gates.json', self.root / 'startup.json')
        bad = copy.deepcopy(startup)
        bad['executableSha256'] = '0' * 64
        (self.root / 'bad.json').write_text(json.dumps(bad))
        with self.assertRaisesRegex(ValueError, 'Installed app'):
            package.seal(self.output, self.root / 'gates.json', self.root / 'startup.json',
                         self.root / 'install.json', self.root / 'bad.json')
        for missing in ('source-interfaces', 'storage-ownership'):
            incomplete = copy.deepcopy(gates)
            incomplete['gates'] = [g for g in incomplete['gates'] if g['id'] != missing]
            (self.root / 'incomplete-gates.json').write_text(json.dumps(incomplete), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'Full release test gates'):
                package.seal(self.output, self.root / 'incomplete-gates.json', self.root / 'startup.json',
                             self.root / 'install.json', self.root / 'installed-startup.json')
        package.seal(self.output, self.root / 'gates.json', self.root / 'startup.json',
                     self.root / 'install.json', self.root / 'installed-startup.json')
        package.verify(self.output)
        (self.output / 'unexpected.map').write_bytes(b'unexpected')
        with self.assertRaisesRegex(ValueError, 'Unexpected public'):
            package.verify(self.output)


    def test_staged_manifest_generation_preserves_binary_and_normalized_text_without_archiving(self):
        text = self.repo / 'src/app.txt'
        text.write_bytes(b'Updated staged source\r\nsecond line\r\n')
        binary = self.repo / 'public/icon.png'
        binary.parent.mkdir()
        binary.write_bytes(b'\x89PNG\r\n\x1a\n\0\xff')
        self.run_git('add', 'src/app.txt', 'public/icon.png')
        text.write_bytes(b'Unstaged author work must stay unchanged')
        before = text.read_bytes()
        result = package.source_manifests(self.repo)
        self.assertFalse(result['archiveCreated'])
        self.assertEqual(text.read_bytes(), before)
        self.assertEqual(binary.read_bytes(), b'\x89PNG\r\n\x1a\n\0\xff')
        # The manifest must describe the staged LF blob, not the changed worktree.
        sums = (self.repo / 'SOURCE_SHA256SUMS.txt').read_text()
        self.assertIn(package.sha(b'Updated staged source\nsecond line\n') + '  src/app.txt', sums)
        self.assertIn(package.sha(binary.read_bytes()) + '  public/icon.png', sums)
        self.assertEqual((self.repo / 'SOURCE_SHA256SUMS.txt').read_bytes(),
                         (self.repo / 'SOURCE_MANIFEST_SHA256.txt').read_bytes())
        self.run_git('add', 'SOURCE_SHA256SUMS.txt', 'SOURCE_MANIFEST_SHA256.txt')
        hashes = [(self.repo / name).read_bytes() for name in ['SOURCE_SHA256SUMS.txt', 'SOURCE_MANIFEST_SHA256.txt']]
        self.assertEqual(package.source_manifests(self.repo, check=True)['mode'], 'check')
        self.assertEqual(hashes, [(self.repo / name).read_bytes() for name in ['SOURCE_SHA256SUMS.txt', 'SOURCE_MANIFEST_SHA256.txt']])

    def test_stale_staged_manifests_fail_before_source_packaging_and_repaired_index_can_archive(self):
        (self.repo / '.gitattributes').write_bytes(b'src/app.txt text eol=crlf\n')
        (self.repo / 'src/app.txt').write_bytes(b'Reviewed new source\r\n')
        self.run_git('add', '.gitattributes', 'src/app.txt')
        with self.assertRaisesRegex(ValueError, 'Stale staged source checksums'):
            package.source_manifests(self.repo, check=True)
        package.source_manifests(self.repo)
        self.run_git('add', 'SOURCE_SHA256SUMS.txt', 'SOURCE_MANIFEST_SHA256.txt')
        self.run_git('-c', 'user.name=Release Test', '-c', 'user.email=release-test@example.invalid', 'commit', '-qm', 'Reviewed manifest update')
        self.commit = self.run_git('rev-parse', 'HEAD').strip()
        self.assertGreater(package.source_archive(self.repo, self.commit, self.root / 'source.zip'), 5)
        with package.zipfile.ZipFile(self.root / 'source.zip') as archive:
            self.assertEqual(archive.read('src/app.txt'), b'Reviewed new source\n')
            self.assertEqual(archive.comment, self.commit.encode())
        package.source_manifests(self.repo, check=True)

    def test_manifest_generation_refuses_tracked_game_data_without_touching_old_metadata(self):
        before = (self.repo / 'SOURCE_SHA256SUMS.txt').read_bytes()
        (self.repo / 'src/original.map').write_bytes(b'Synthetic forbidden native payload')
        self.run_git('add', 'src/original.map')
        with self.assertRaisesRegex(ValueError, 'Private/binary source payload'):
            package.source_manifests(self.repo)
        self.assertEqual((self.repo / 'SOURCE_SHA256SUMS.txt').read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
