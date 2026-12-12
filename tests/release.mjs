// Usage: node tests/release.mjs
import assert from 'node:assert/strict';
import { notes, roll } from '../scripts/release.mjs';

const md = `Intro.

## Unreleased

<!-- template -->

### Breaking changes

- \`sfk up\` needs --stack now.

### Added

### Fixed

- A fix.

## 0.1.0 (2026-12-01)

### Added

- First release.
`;

const rolled = roll(md, '0.2.0', '2026-12-11');
assert.equal(notes(rolled, '0.2.0'), '### Breaking changes\n\n- `sfk up` needs --stack now.\n\n### Fixed\n\n- A fix.\n');
assert.equal(notes(rolled, '0.1.0'), '### Added\n\n- First release.\n');
assert.match(rolled, /^Intro\.\n\n## Unreleased\n\n<!--[^\n]*-->\n\n## 0\.2\.0 \(2026-12-11\)\n/);
assert.throws(() => roll(rolled, '0.3.0', '2026-12-12'), /nothing under/);
assert.equal(notes(md, '0.2.0-rc.1'), notes(rolled, '0.2.0'));
assert.throws(() => notes(md, '9.9.9'), /no notes/);
console.log('release: ok');
