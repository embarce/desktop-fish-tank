#!/usr/bin/env node
// Reuse Rust's installed Cargo even if a fresh terminal or IDE didn't load ~/.cargo/env.
// Preserve existing path order; this launcher doesn't install Rust or edit shell profiles.
import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };
const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH';
const localCargo = join(env.CARGO_HOME || join(homedir(), '.cargo'), 'bin');
const candidates = [...new Set([localCargo, '/opt/homebrew/bin', '/usr/local/bin',
  join(homedir(), '.local', 'bin'), ...(env[pathKey] || '').split(delimiter).filter(Boolean)]
  .map(entry => resolve(entry)))];
env[pathKey] = candidates.join(delimiter);
env.CARGO_HOME ??= join(homedir(), '.cargo');
env.RUSTUP_HOME ??= join(homedir(), '.rustup');
const isWindows = process.platform === 'win32';
const has = (dir, name) => {
  try { accessSync(join(dir, isWindows ? name + '.exe' : name), constants.X_OK); return true; }
  catch { return false; }
};
if (!candidates.some(dir => has(dir, 'cargo') && has(dir, 'rustc'))) {
  console.error('找不到 Cargo / Rust。请先安装 Rust：https://rustup.rs。安装完成后重新运行。');
  process.exit(1);
}
if (process.argv[2] === 'test') {
  // This verification entry uses an explicit fresh binary, independent of
  // Cargo incremental artifacts that share a hash when source mtimes don't change.
  const result = spawnSync(process.execPath, [join(root, 'scripts', 'rust-host-test.cjs')], { cwd: root, env, stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
if (isWindows && !env.npm_execpath) env.npm_execpath = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const cli = join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
if (!existsSync(cli)) {
  console.error('本机还没安装前端依赖。请先在项目目录运行 npm install。');
  process.exit(1);
}
const args = process.argv.slice(2);
if (!args.length) args.push('--help');
const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, env, stdio: 'inherit' });
if (result.error) { console.error(`无法启动 Tauri CLI：${result.error.message}`); process.exit(1); }
process.exit(result.status ?? 1);
