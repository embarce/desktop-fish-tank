# Development & Contributing

Language / 语言: **English** · [简体中文](https://github.com/embarce/desktop-fish-tank/blob/master/docs/wiki/Development.md)

PRs are welcome for all kinds of improvements: cleanup, bug fixes, performance, cross-platform support, tests, pixel animation and documentation. This project is released under the [MIT License](https://github.com/embarce/desktop-fish-tank/blob/master/LICENSE); submitting a PR means you agree to license your contribution under MIT.

## Prerequisites

- Node.js 24+ / npm 11+
- Rust stable ([rustup](https://rustup.rs))
- macOS for native builds; Windows / Linux builds and on-device validation are still works in progress

`scripts/desktop-run.mjs` automatically looks for Cargo in `~/.cargo/bin`, Homebrew and the existing `PATH`, so you do not have to edit your shell config manually.

## Run locally

```sh
npm install
npm run desktop:dev   # native Tauri window (compiles Rust on first run)
npm run dev           # browser preview, for UI debugging only
```

## Project layout

| Path | Responsibility |
| --- | --- |
| `src/app/domain/` | Independently testable system mapping, school physics, Dragon Gate evolution, perch geometry and copy |
| `src/app/theme/` | Procedural pixel drawing sources `art.ts` and brand icon source `logo.ts` |
| `src/components/` | Tank, Tide Shelf, Settings and everyday windows |
| `src/assets/art/` | 19-slot WebP pixel pack exported from the drawing sources |
| `src-tauri/src/` | Tauri entry point, system sampling, SQLite, clipboard, file tray, window level |
| `src-tauri/capabilities/` | Minimal permission configuration |
| `docs/` | Architecture, scenery, evolution, HUD, validation, art briefs and Wiki sources |
| `tests/` | Domain unit tests and Playwright browser regression |
| `scripts/` | Pixel pack and icon export / QA scripts |

## Tests and checks

```sh
npm run check          # TypeScript + production build + domain unit tests + Rust host tests
npx playwright install chromium-headless-shell   # once, before browser tests
npm run test:browser   # rebuild and verify visible / interactive regions
cargo test --lib --manifest-path src-tauri/Cargo.toml
npm run check:art      # validate the 19-slot pixel pack
npm run check:logo     # verify pixel-exact brand icons
node scripts/gen-pixel-pack.mjs   # re-export the pixel pack from art.ts
npm run art:logo       # re-export icons from logo.ts
```

Rust tests marked `#[ignore]` touch the real system clipboard or run `/usr/sbin/purge`; back up your clipboard before running `cd src-tauri && cargo test --lib -- --ignored --test-threads=1`.

## Art and boundary conventions

- Logical pixel spec **320×280**, rendered at 2× to 640×560; desktop-pet mode 0.5× (320×280), displayed only at 0.5× / 1× to keep pixels sharp.
- To change art, edit `art.ts` / `logo.ts` and re-export with the scripts under `scripts/` — never hand-edit exported images.
- Single source of truth for scenery geometry and copy: `src/app/domain/scenery.ts`; for pixel drawing: `art.ts`; Tauri capabilities stay least-privilege.
- Art delivery spec: [美术交付任务书](https://github.com/embarce/desktop-fish-tank/blob/master/docs/art/%E7%BE%8E%E6%9C%AF%E4%BA%A4%E4%BB%98%E4%BB%BB%E5%8A%A1%E4%B9%A6.md) and [manifest.schema.json](https://github.com/embarce/desktop-fish-tank/blob/master/docs/art/manifest.schema.json).

## Pull request workflow

1. Fork the repo and create a topic branch (`fix/...`, `feat/...`, `docs/...`), keeping changes focused.
2. Run `npm run check`; also run `npm run test:browser` for UI changes, and `npm run check:art` / `npm run check:logo` for art changes.
3. In the PR description explain **what changed, why, and how you verified it**; attach before/after screenshots for visual changes.
4. When unsure whether a change fits the direction, open an issue to discuss first.

## Good first contributions

- Windows plain-text clipboard monitoring / write-back, Windows Tide Shelf file pickup, Linux clipboard and memory purging
- Automatic avoidance of the visible Dock area, window-level edge cases, 0.5× / 1× pixel sharpness
- Domain / bridge boundary refactoring, tighter types, more unit and browser regression coverage
- New resident species on the same grid, translations and documentation improvements

For more detail, see [ARCHITECTURE.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/ARCHITECTURE.md), [VALIDATION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/VALIDATION.md) and [NEXT.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/NEXT.md).
