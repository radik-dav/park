#!/usr/bin/env python3
"""Fail closed on known credential leaks; print paths, never matched values."""
import pathlib
import re
import sys

root = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[1]
failures = []

def require(path, condition, rule):
    if not condition:
        failures.append(f'{path}: {rule}')

config = (root / 'packages/web/playwright.config.ts').read_text()
require('playwright.config.ts', 'outputDir: `${apiStorage}/results`' in config,
        'error contexts must stay in disposable storage')
require('playwright.config.ts', "reporter: 'list'" in config,
        'persistent credential-bearing reporters are prohibited')
for option in ('trace', 'screenshot', 'video'):
    require('playwright.config.ts', bool(re.search(rf"\b{option}:\s*['\"]off['\"]", config)), f'{option} must be off')
require('playwright.config.ts', 'reuseExistingServer: true' not in config and '!isCI' not in config,
        'must not reuse an existing server')
require('playwright.config.ts', 'PCA_OWNER_PASSWORD: password' in config,
        'bootstrap credential must be passed through environment')
for base in ('packages/web/e2e', '.github/workflows'):
    for path in (root / base).rglob('*'):
        if not path.is_file():
            continue
        text = path.read_text()
        require(str(path.relative_to(root)), not re.search(
            r"PCA_OWNER_PASSWORD\s*[:=]\s*['\"]?[\w-]{4,}", text),
            'literal bootstrap password is prohibited')
        require(str(path.relative_to(root)), not re.search(
            r"getByLabel\(['\"]Пароль['\"]\)\.fill\(['\"][^'\"]+", text),
            'UI login must not use a fixed password')
        require(str(path.relative_to(root)), 'playwright-report/' not in text,
                'credential-bearing reports must not be uploaded')
backend = (root / 'packages/api/src/lib.rs').read_text()
require('packages/api/src/lib.rs', 'BootstrapPasswordRequired' in backend,
        'fresh database must require a password')
require('packages/api/src/lib.rs', '{generated}' not in backend,
        'generated password must not be logged')
if failures:
    print('\n'.join(failures), file=sys.stderr)
    sys.exit(1)
print('Credential security policy passed')
