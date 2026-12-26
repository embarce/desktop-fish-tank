// Direct compilation of production geometry, independent of app/runtime caches.
const { spawnSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { mkdtempSync, rmSync } = require('node:fs');
const { homedir, tmpdir } = require('node:os');
const root = resolve(__dirname, '..');
const outputDir = mkdtempSync(join(tmpdir(), 'lantern-dock-test-'));
const compiler = join(process.env.RUSTUP_HOME || join(homedir(), '.rustup'), 'toolchains', 'stable-aarch64-apple-darwin', 'bin', 'rustc');
if (!require('node:fs').existsSync(compiler)) {
  console.error('找不到 Rust 编译器；请先安装 Rust：https://rustup.rs');
  process.exit(1);
}
let exitCode = 0;
try {
  const checks = [
    ['lantern_geometry', 'src-tauri/tests/dock.rs', 'geometry-check'],
    ['lantern_interaction', 'src-tauri/tests/interaction.rs', 'interaction-check'],
  ];
  for (const [name, source, binary] of checks) {
    const exe = join(outputDir, binary);
    const compiled = spawnSync(compiler, ['-O', '--edition=2021', '--crate-name', name, source, '-o', exe], { cwd: root, stdio: 'inherit' });
    if (compiled.status !== 0) { exitCode = compiled.status ?? 1; break; }
    const ran = spawnSync(exe, [], { cwd: root, stdio: 'inherit' });
    if (ran.status !== 0) { exitCode = ran.status ?? 1; break; }
  }
} finally { rmSync(outputDir, { recursive: true, force: true }); }
process.exit(exitCode);
