// Live workspace hooks run dist/cli.js, so a build goes to dist.next and replaces dist in one rename.
import fs from 'node:fs';

fs.chmodSync('dist.next/cli.js', 0o755);
const old = `dist.old-${process.pid}`;
if (fs.existsSync('dist')) fs.renameSync('dist', old);
fs.renameSync('dist.next', 'dist');
fs.rmSync(old, { recursive: true, force: true });
