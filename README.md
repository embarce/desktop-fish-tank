# Lantern Tide · 潮汐窗

> A small pixel reef that lives in the corner of your desktop.

[![Tauri 2](https://img.shields.io/badge/Tauri-2.0-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Platform](https://img.shields.io/badge/platform-macOS-lightgrey)](https://www.apple.com/macos/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](#contributing)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [简体中文](README.zh-CN.md)

<p align="center">
  <img src="docs/screenshots/tank-preview.png" alt="Lantern Tide live tank with koi, Dragon Gate and pixel HUD" width="640" />
</p>
<p align="center"><sub>Live render from the in-code pixel engine (browser preview at 2×): koi, Dragon Gate, reef scenery and HUD. All pixel art is drawn in code.</sub></p>

Lantern Tide is a transparent, desktop-corner aquarium built with **Tauri 2**, **TypeScript**, and **Canvas**. A school of pixel residents swims over your wallpaper beside a warm sandy reef, a breathing shell, a seahorse, and a live pixel clock. The Rust side samples system metrics and manages local storage; the pixel scene is drawn from a single procedural source in `src/app/theme/art.ts` and can be exported as a 19-slot WebP pack.

All artwork is original, procedurally drawn pixel art. No commissioned commercial assets and no copied anime/game characters.

## Features

- **Pick your residents** — single resident or a school (same species or up to 6 mixed species) from clownfish, tangs, pufferfish, angelfish, sea turtles, octopuses, swimmers (including the little whale maid), and the guardian dragon *Ayao*. Settings sync live to open tank windows.
- **Layered swimming** — burst-and-glide motion, limited turn rate, loose schooling, selective feeding (only a few hungry residents claim food and intercept it mid-way), startle-and-hide arcs, and quiet nighttime rest near the reef. Most residents have 3 animation frames; the dragon and whale maid loop three phases of one continuous stroke.
- **Interactive scenery** — three one-resident perches (a rock cave, a seaweed clump, and pink coral). Click an empty perch to invite the nearest eligible resident in, click again to call it out. Startled fish can duck into nearby cover; at night residents settle into the cave, seaweed, and coral. See [docs/SCENERY.md](docs/SCENERY.md).
- **System-aware mood** — CPU and memory usage shift swimming pace, mist, and status text; local time dims the water at night; optional manual city weather (Open-Meteo) adds rain tint and particles. No thresholds are user-configurable yet, and missing readings are never faked.
- **Feeding & sound** — drop up to 14 pellets with `F`; Web Audio synthesizes the water sound, off by default, with no bundled third-party audio.
- **Tide Shelf** — a temporary file-reference tray (up to 24 references / 1 GiB) with opt-in byte copies, backed by local SQLite. See [docs/PORTER.md](docs/PORTER.md).
- **Shared pixel UI** — the tank HUD, shelf drawer, and settings window share one deep-sea palette, 2px hard borders, stepped shadows, and 16×16 hand-drawn pixel icons. Silkscreen is self-hosted for Latin labels and numerals; Noto Serif SC is used for long-form Chinese text.

## Getting Started

### Prerequisites

- Node.js 24.14+ / npm 11.11+
- Rust stable via [rustup](https://rustup.rs)
- macOS for the native desktop build. Windows and Linux builds have not been verified end-to-end; contributions are welcome.

`desktop:dev` and `desktop:build` look for Cargo in `~/.cargo/bin`, Homebrew, or your existing `PATH` — no manual shell setup needed.

```sh
npm install
npm run desktop:dev   # native Tauri window (first run compiles Rust)
npm run dev           # browser preview, for UI debugging only
```

### Controls

| Input | Action |
| --- | --- |
| `F` | Scatter fish food |
| `M` | Toggle synthesized water sound |
| `Esc` | Close the Tide Shelf drawer |
| Drag top-right grip / top-left badge | Move the window |
| Small arrow next to grip | Collapse / expand the right toolbar (remembered) |
| Right toolbar | Open Tide Shelf, pin window, open Settings, stow tank |
| Hover resident / scenery | Show name, description, or perch occupant |
| Click water / perch | Ripple & bubbles / invite or release a resident |

By default on macOS the window floats slightly above the Dock but below menus and system dialogs; the pin button toggles between floating and normal window level.

## Project Layout

```text
src/app/domain/          Pure, testable mapping + school physics + scenery geometry
src/app/theme/           Procedural pixel engine (art.ts) and brand icons (logo.ts)
src/components/          Tank, Tide Shelf, settings and daily windows
src/styles/index.css     Shared deep-sea palette, font variables
src/assets/art/          Exported 19-slot WebP pack (manifest + assets/art/**.webp)
src-tauri/src/           Tauri entry, system sampling, SQLite, clipboard, porter, window level
src-tauri/capabilities/  Minimal permissions for the two windows
docs/                    Architecture, scenery rules, privacy, validation, art briefs
tests/                   Domain unit tests + Playwright DOM interaction tests
scripts/                 Pixel pack & logo export/validation tools
```

Architecture decisions and component boundaries live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Verification

```sh
npm run check          # TypeScript + production build, domain unit tests, Rust host tests
npx playwright install chromium-headless-shell   # once, before browser tests
npm run test:browser   # rebuild, then verify visible/interactive regions
npm run desktop:build  # production desktop bundle (signed installer needs extra setup)

cargo test --lib --manifest-path src-tauri/Cargo.toml   # Rust data/clipboard/porter tests
npm run check:art      # validate 19-slot pixel pack (frames, alpha, palette, size budget)
npm run check:logo     # verify exported icons match 16px/32px pixel masters
node scripts/gen-pixel-pack.mjs   # re-export src/assets/art from art.ts
npm run art:logo       # re-export favicon, Tauri icons, .icns / .ico
```

Three `#[ignore]`d Rust tests touch the real system clipboard or run `/usr/sbin/purge`; run them deliberately with `cd src-tauri && cargo test --lib -- --ignored --test-threads=1` and back up your clipboard first. Coverage notes and known gaps are in [docs/VALIDATION.md](docs/VALIDATION.md).

## Privacy & Local Data

Local state lives in `aquarium.json` plus `lantern-tide.sqlite3` (WAL, mode `0600`) in the app data directory: `metrics_history` (24h / 20k rows), `clipboard_history` (macOS plain-text only, 200 items max, 64 KB each, pausable and clearable), `shelf_files` (references + opt-in copies), and `meta`. City weather is only fetched when manually requested; there is no background location or implicit upload. Clipboard text is stored unencrypted and protected only by user-directory and file permissions. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/CREDITS.md](docs/CREDITS.md) for details.

## Documentation

- [Installation & running (unsigned builds)](docs/release/INSTALL.md) — macOS / Windows setup and how to allow an unsigned app
- [Release process](docs/release/RELEASING.md) — local cross-platform bundling and GitHub Actions workflow
- [Wiki](docs/wiki/en/Home.md) — [Features](docs/wiki/en/Features.md) · [FAQ](docs/wiki/en/FAQ.md) · [Development](docs/wiki/en/Development.md) · [Language index](docs/wiki/README.md)

## Contributing

**PRs are very welcome.** Whether you want to clean up code, fix a bug, improve performance, add tests, extend cross-platform support, polish pixel animation, or improve the docs, please open an issue or a pull request.

### Good places to start

- **Cross-platform gaps**: Windows clipboard text monitoring / text write-back, Linux clipboard and memory purge, Windows file pickup in Tide Shelf, Linux file write-back.
- **Desktop polish**: automatically avoiding the Dock's visible bounds, window level edge cases, 0.5× / 1× pixel crispness.
- **Code quality**: refactoring the domain/bridge boundary, tightening types, adding unit or browser regression tests, removing dead code.
- **Content & i18n**: new resident species drawn on the same logical pixel grid, translations, and documentation fixes.

### Before opening a PR

1. Fork the repo and create a topic branch (`fix/...`, `feat/...`, `docs/...`).
2. Keep the change focused — small, reviewable PRs land fastest.
3. Run `npm run check` and, for UI or browser changes, `npm run test:browser`. For art changes also run `npm run check:art` / `npm run check:logo`.
4. Edit pixel art in `src/app/theme/art.ts` (or `logo.ts`) and re-export with `scripts/gen-pixel-pack.mjs` / `scripts/gen-logo.mjs`; don't hand-edit the generated WebP/PNG files.
5. Respect the documented boundaries: scenery geometry and copy come from `src/app/domain/scenery.ts`, the pixel drawing source is `art.ts`, and native capabilities stay minimal.
6. In the PR description, explain **what changed, why, and how you verified it**; attach before/after screenshots for visual changes.

Be kind and constructive in issues and reviews. If you're unsure whether an idea fits, open an issue first — discussion is cheap.

Detailed Chinese documentation, including the art delivery brief, is in [README.zh-CN.md](README.zh-CN.md) and [docs/](docs/).

## License

Released under the [MIT License](LICENSE). By submitting a pull request, you agree that your contribution is licensed under MIT as well. Third-party dependencies, self-hosted fonts (SIL OFL), and Open-Meteo data (CC BY 4.0) carry their own terms — see [docs/CREDITS.md](docs/CREDITS.md).
