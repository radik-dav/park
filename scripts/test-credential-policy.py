import pathlib
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
GATE = ROOT / 'scripts/check-credential-policy.py'

class CredentialPolicyTest(unittest.TestCase):
    def test_gate_rejects_leak_regressions(self):
        for path, before, after in [
            ('packages/web/playwright.config.ts', "trace: 'off'", "trace: 'on'"),
            ('packages/web/playwright.config.ts', 'outputDir: `${apiStorage}/results`', "outputDir: './test-results'"),
            ('.github/workflows/release.yml', '-e PCA_OWNER_PASSWORD', '-e PCA_OWNER_PASSWORD=static-password'),
            ('packages/api/src/lib.rs', 'BootstrapPasswordRequired', 'OtherError'),
        ]:
            with self.subTest(path=path), tempfile.TemporaryDirectory() as tmp:
                root = pathlib.Path(tmp)
                for name in ['packages/web/playwright.config.ts', 'packages/api/src/lib.rs', '.github/workflows/release.yml']:
                    dest = root / name
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(ROOT / name, dest)
                p = root / path
                p.write_text(p.read_text().replace(before, after))
                result = subprocess.run(['python3', str(GATE), str(root)], capture_output=True)
                self.assertEqual(result.returncode, 1)
                self.assertNotIn(b'static-password', result.stderr)

class RunnerTest(unittest.TestCase):
    def test_capture_overrides_are_rejected_before_start(self):
        for arg in ['--trace=on', '--config=other.ts', '-c', '-cother.ts',
                    '--output=reports', '-o', '--reporter=html', '--add-reporter=html']:
            with self.subTest(arg=arg):
                result = subprocess.run(['node', str(ROOT / 'packages/web/scripts/run-e2e.mjs'), arg],
                                        capture_output=True, text=True)
                self.assertEqual(result.returncode, 1)
                self.assertIn('policy forbids', result.stderr)
                self.assertEqual(result.stdout, '')

    def test_password_is_random_redacted_and_storage_removed(self):
        import os
        import json
        with tempfile.TemporaryDirectory() as tmp:
            stub = pathlib.Path(tmp) / 'corepack'
            stub.write_text("""#!/usr/bin/env python3
import os, sys, json, hashlib
p = os.environ['PARK_E2E_PASSWORD']
# Deliberately split writes to exercise buffering across chunks.
sys.stdout.write(p[:20]); sys.stdout.flush()
sys.stdout.write(p[20:] + '\\n'); sys.stdout.flush()
sys.stderr.write(p + '\\n')
print(json.dumps({'hash': hashlib.sha256(p.encode()).hexdigest(), 'storage': os.environ['PARK_E2E_STORAGE']}))
sys.exit(1)
""")
            stub.chmod(0o700)
            env = dict(os.environ, PATH=tmp + os.pathsep + os.environ['PATH'])
            env.pop('GITHUB_ACTIONS', None)
            results = []
            for _ in range(2):
                result = subprocess.run(['node', str(ROOT / 'packages/web/scripts/run-e2e.mjs')],
                                        capture_output=True, text=True, env=env)
                self.assertEqual(result.returncode, 1)
                self.assertTrue(result.stdout.startswith('[REDACTED]\n'))
                self.assertEqual(result.stderr, '[REDACTED]\n')
                metadata = json.loads(result.stdout.splitlines()[1])
                self.assertFalse(pathlib.Path(metadata['storage']).exists())
                results.append(metadata['hash'])
            self.assertNotEqual(results[0], results[1])

if __name__ == '__main__':
    unittest.main()
