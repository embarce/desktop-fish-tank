// Direct compilation of production geometry, independent of app/runtime caches.
const { spawnSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { mkdtempSync, rmSync } = require('node:fs');
const { homedir, tmpdir } = require('node:os');
const root = resolve(__dirname, '..');
const outputDir = mkdtempSync(join(tmpdir(), 'lantern-dock-test-'));
const exe = join(outputDir, 'geometry-check');
const compiler = join(process.env.RUSTUP_HOME || join(homedir(), '.rustup'), 'toolchains', 'stable-aarch64-apple-darwin', 'bin', 'rustc');
if (!require('node:fs').existsSync(compiler)) {
  console.error('找不到 Rust 编译器；请先安装 Rust：https://rustup.rs');
  process.exit(1);
}
try {
  const r = spawnSync(compiler, ['-O', '--edition=2021', '--crate-name', 'lantern_geometry', 'src-tauri/tests/dock.rs', '-o', exe], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  const t = spawnSync(exe, [], { cwd: root, stdio: 'inherit' });
  process.exit(t.status ?? 1);
} finally { rmSync(outputDir, { recursive: true, force: true }); }
