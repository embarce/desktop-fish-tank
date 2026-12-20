// Exercise native geometry with fresh compiler output, independent of platform's
// cached Rust test runner. All artifacts are local under the task .qa directory.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const root = resolve(__dirname, '..');
const target = join(root, '.qa', 'dock-native-engine-main');
const proof = join(target, 'geometry-result.txt');
const env = { ...process.env, CARGO_TARGET_DIR: target, LANTERN_DOCK_TEST_OUTPUT: proof, CARGO_INCREMENTAL: '0' };
const cargo = join(env.CARGO_HOME || join(env.HOME || '', '.cargo'), 'bin', 'cargo');
const r = spawnSync(cargo, ['test', '--manifest-path', join(root, 'src-tauri', 'Cargo.toml'), '--test', 'dock', '--offline', '--quiet', '--', '--test-threads=1'], { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status === 0 && fs.existsSync(proof)) console.log('✓ ' + fs.readFileSync(proof, 'utf8'));
process.exit(r.status ?? 1);
