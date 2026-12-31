# Lantern Tide · 潮汐窗

> A small pixel reef that lives in the corner of your desktop.

[![Tauri 2](https://img.shields.io/badge/Tauri-2.0-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Version](https://img.shields.io/badge/version-0.2.2-f2ca84)](docs/release/NOTES_v0.2.2.en.md)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20(unsigned)-lightgrey)](docs/release/INSTALL.md)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](#contributing)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

English | [简体中文](README.zh-CN.md)

<p align="center">
  <img src="docs/screenshots/tank-preview.png" alt="Lantern Tide pixel reef with fish, Dragon Gate, pillars and HUD" width="640" />
</p>
<p align="center"><sub>Browser preview at 2× (simulated readings): fish school, Dragon Gate, movable conch and pillars, and the live HUD.</sub></p>

Lantern Tide is a transparent, desktop-corner aquarium built with **Tauri 2**, **TypeScript**, and **Canvas**. A small procedural pixel reef sits over your wallpaper with a school of fish, turtles, octopuses, original pixel swimmers, the dragon-seed koi, an optional guardian dragon *A-Yao*, a breathing clam, a seahorse, weather and a live clock. Rust samples local system state and owns persistence; the scene is drawn from `src/app/theme/art.ts` and exported as a 25-slot WebP pack.

All artwork is original, procedurally drawn pixel art. No commissioned commercial assets and no copied anime or game characters.

## Highlights

- **Living reef & residents** — single resident or a small school (same species or mixed up to 6 species), including fish, turtles, octopuses, original swimmers, the extra dragon-seed koi, and the optional guardian dragon *A-Yao*. Residents school, burst-and-glide, feed selectively, hide when startled, keep awake through the night under a warm lamp (a slower, softer night sail), and occupy the cave, kelp and pink-coral perches. Hovering near the water makes bold fish look over and escort a sweeping pointer; clicking a name tag makes that resident turn and flick its tail; long-unfed residents glance up and gather at the surface. Settings sync live to open tank windows.
- **Dragon Gate & replay** — the koi starts as a fry, grows into a carp and gold koi at 15 / 40 open-tank minutes, and becomes ready at one hour. Click the gate to begin the leap, fireworks and A-Yao unlock. Once unlocked, **Prepare Leap of the Dragon Gate** in Settings lets you replay the ceremony without another hour-long wait.
- **Species Codex & evolution** — a dedicated Species Codex window with 8 system species lines, 28 forms and 4 branching lines, plus 11 achievements. Individuals carry evolution level Lv.1–5, body size, vitality / spirit / affinity traits, care focus, immutable history and old-form appearance echoes. Evolution is always confirmed by the player; ready residents can run as a sequential ceremony queue.
- **Custom species workshop** — import PNG / WebP / JPEG and process it locally into a three-frame pixel sprite, start from a deterministic rule-based generator, or draw on a 32×32 16-colour editor. Build 2–5 forms with finite evolution conditions, publish immutable versions, migrate individuals deliberately, and export/import local `.tidespecies` packages. An external image model is optional and only runs after an explicit confirmation and click.
- **Scenery Studio** — five starter schemes, four water themes, six built-in props, local custom three-frame props, up to 24 decorations, and movable/toggleable conch, dragon pillars and shipwreck. Save and apply schemes to the live tank, or export/import `.tidescenery` files. The ecological cave, kelp and coral spots and the Dragon Gate stay fixed.
- **System-aware water** — CPU drives current, memory drives pressure and haze, trusted CPU/SoC temperature or OS thermal state drives warmth and boiling bubbles, battery drives tide, and free disk space drives the reef-bed shimmer. Missing readings stay neutral; unknown is never rendered as zero. Click the status plate for real values and sources, or turn **React to system status** off in Settings.
- **Tide Shell** — the golden conch opens one independent 380×500 chat window. Configure any OpenAI-compatible `http/https` endpoint, discover models, set answer length and temperature, and attach up to three images. API keys live in the OS credential store in release builds. Conversations are memory-only and nothing from the tank, clipboard or system is injected automatically.
- **Tide Focus & Tide Audio** — run 15 / 25 / 50 minute focus sessions from the clock; completing one drops a Golden Morsel from the Dragon Gate and adds 25% Tide Glow (the first four completions per day count, up to 100% and the permanent Gold Scale). Tide Audio is a five-track local Web Audio mixer — Deep Current, Rain on Water, Bubble Drift, Warm Noise and Sparse Keys — with master volume, five presets, warm-noise character and interaction accents. Sound remains off by default.
- **Tide Shelf, Tide Palette & quick actions** — Tide Shelf combines clipboard history and a file-reference tray, now accepting native local file drops. Dropped files are validated and stored as references only; copying bytes still requires an explicit **Stage copy** action. Tide Palette and shortcuts (`C`, `Ctrl/⌘ K`, `T`, `G`, `S`, `?`) gather clipboard, files and actions in one panel. Optional clipboard quick actions offer translate / explain / summarize only after a click, then write the result back to the clipboard.
- **Language & quiet extras** — core UI copy follows the system language or switches live between Simplified Chinese and English without auto-translating user content. The daily fish inner voice uses deterministic bilingual local templates by default; **Let Tide Shell polish the line** is an explicit opt-in that sends only allowlisted coarse bands. Optional Typing Plankton needs no extra system permission: it reuses the clipboard watcher and drops a speck onto the water every 5 copied text snippets, counting only in memory.
- **Shared pixel UI** — the tank HUD, Tide Shelf, Settings, Tide Shell, Species Codex and Scenery Studio share one deep-sea palette, 2px hard borders, stepped shadows and 16×16 pixel icons. Silkscreen is self-hosted for pixel labels and numerals; Noto Serif SC and Bricolage Grotesque are self-hosted for longer text.

## Getting Started

### Prerequisites

- Node.js 24.14+ / npm 11.11+
- Rust stable via [rustup](https://rustup.rs)
- macOS is the primary desktop target. CI also produces an unsigned Windows NSIS installer, but it has not yet been accepted end-to-end on physical Windows hardware; Linux builds are not verified.

`desktop:dev` and `desktop:build` look for Cargo in `~/.cargo/bin`, Homebrew, or your existing `PATH` — no manual shell setup needed.

```sh
npm install
npm run desktop:dev   # native Tauri window (first run compiles Rust)
npm run dev           # browser preview, for UI debugging only
```

### Controls

Tank shortcuts are active while the tank window has focus; they are not system-wide global hotkeys.

| Input | Action |
| --- | --- |
| `F` | Drop a pinch of food (up to 14 pellets) |
| `M` | Toggle Tide Audio |
| `Shift M` | Open Settings, where the Tide Audio mixer lives |
| `C` | Open Tide Palette on clipboard history |
| `Ctrl/⌘ K` | Open Tide Palette actions |
| `T` | Open or close Tide Focus |
| `G` | Open or summon Tide Shell |
| `S` | Open or close Tide Shelf |
| `?` | Open Tide Palette actions |
| `Esc` | Close the active panel or Tide Shelf |
| Drag top-right grip / top-left badge | Move the window |
| Arrow beside the grip | Collapse / expand the right care rail (remembered) |
| Right care rail | Feed, sound, Tide Shelf, pin level, Species Codex, Settings, stow tank |
| Hover / click resident, scenery, water or perch | Identify, ripple / bubbles, invite or release a resident |

The pin button toggles the tank between floating above normal windows and the normal window level. Automatic Dock avoidance on macOS is still pending.

## Project Layout

```text
src/app/domain/          Pure habitat, species/evolution, scenery, focus, sound, daily-fish and tank physics rules
src/app/theme/           Procedural pixel engine (art.ts), species/scenery art and brand icons
src/app/i18n.ts          Typed Chinese/English messages plus legacy live DOM translation
src/components/          Tank, Tide Shelf, Settings, Tide Shell, Species Codex and Scenery Studio
src/styles/index.css     Shared deep-sea palette and self-hosted font variables
src/assets/art/          Exported 25-slot WebP pack (manifest + assets/art/**.webp, pack 0.5.0)
src-tauri/src/           Tauri host, metrics, SQLite, clipboard, Tide Shelf, conch, typing and window logic
src-tauri/capabilities/  Minimal window capabilities
docs/                    Architecture, release notes, privacy, mapping, species, scenery and validation docs
tests/                   Domain unit tests + Playwright DOM interaction tests
scripts/                 Pixel pack, logo and desktop launch helpers
```

Architecture decisions and boundaries live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Feature contracts are in [docs/HARDWARE_MAPPING.md](docs/HARDWARE_MAPPING.md), [docs/SPECIES_EVOLUTION.md](docs/SPECIES_EVOLUTION.md), [docs/SCENERY_STUDIO.md](docs/SCENERY_STUDIO.md), [docs/CONCH.md](docs/CONCH.md), [docs/PORTER.md](docs/PORTER.md), [docs/I18N.md](docs/I18N.md), [docs/BEHAVIORAL_LOOP.md](docs/BEHAVIORAL_LOOP.md) and [docs/SENSING_SIGNALS.md](docs/SENSING_SIGNALS.md).

## Verification

```sh
npm run check          # TypeScript + production build, domain unit tests, Rust host tests
npx playwright install chromium-headless-shell   # once, before browser tests
npm run test:browser   # rebuild, then verify visible/interactive regions
npm run desktop:build  # production desktop bundle (signed installer needs extra setup)

cargo test --lib --manifest-path src-tauri/Cargo.toml   # Rust data/clipboard/porter tests
npm run check:art      # validate 25-slot pixel pack (frames, alpha, palette, size budget)
npm run check:logo     # verify exported icons match 16px/32px pixel masters
node scripts/gen-pixel-pack.mjs   # re-export src/assets/art from art.ts
npm run art:logo       # re-export favicon, Tauri icons, .icns / .ico
```

Three `#[ignore]`d Rust tests touch the real system clipboard or run `/usr/sbin/purge`; run them deliberately with `cd src-tauri && cargo test --lib -- --ignored --test-threads=1` and back up your clipboard first. Coverage notes and known gaps are in [docs/VALIDATION.md](docs/VALIDATION.md).

## Privacy & Local Data

Preferences live in `aquarium.json`. Local runtime data lives in `lantern-tide.sqlite3` (WAL, mode `0600`) in the app data directory:

- `metrics_history` — 24h / 20k rows of numeric CPU, memory and disk readings.
- `clipboard_history` — macOS plain-text history, 200 items max, 64 KB each, pausable and clearable; stored unencrypted and protected by user-directory and file permissions.
- `shelf_files` — Tide Shelf references plus opt-in staged copy metadata.
- `species_state`, `species_catalog`, `fish_creatures`, `scenery_designs`, `scenery_meta` — codex snapshots, immutable species versions, individuals, schemes and the active scheme.
- `meta` — small local state such as the clipboard pause flag, focus / Tide Glow state and schema markers.

Location defaults to a one-time city-level IP lookup (can be turned off; sends your IP to ipwho.is / ipinfo.io), or you can search for any city worldwide; clicking "Allow precise location" asks the system for permission once and never tracks you in the background. Weather itself comes from Open-Meteo. There is no telemetry or implicit upload. Tide Shell conversations and images stay in memory and are never written to SQLite. Networked model paths require an explicit action or opt-in: Tide Shell chat, clicked clipboard quick actions, optional fish-whisper polish, and confirmed external image generation. Typing Plankton counts only accepted copy events in memory, never reads or stores extra clipboard content, and never goes online. The anonymous social bottle concept is deferred and is not part of v0.2.2. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/CREDITS.md](docs/CREDITS.md).

## Documentation

- [Release notes v0.2.2](docs/release/NOTES_v0.2.2.en.md) · [v0.2.1](docs/release/NOTES_v0.2.1.en.md) · [v0.2.0](docs/release/NOTES_v0.2.0.en.md)
- [Installation & running (unsigned builds)](docs/release/INSTALL.md) — macOS / Windows setup and first-launch approval
- [Release process](docs/release/RELEASING.md) — local cross-platform bundling and GitHub Actions workflow
- [Wiki](docs/wiki/en/Home.md) — [Features](docs/wiki/en/Features.md) · [FAQ](docs/wiki/en/FAQ.md) · [Development](docs/wiki/en/Development.md) · [Language index](docs/wiki/README.md)

## Contributing

**PRs are very welcome.** Whether you want to clean up code, fix a bug, improve performance, add tests, extend cross-platform support, polish pixel animation, or improve the docs, please open an issue or a pull request.

### Good places to start

- **Cross-platform gaps**: Windows clipboard text monitoring / write-back (Typing Plankton rides on the same text-copy watcher), Windows file pickup in Tide Shelf, and Linux clipboard and memory purge.
- **Desktop polish**: automatic Dock avoidance, window-level edge cases, and 0.5× / 1× pixel crispness.
- **Code quality**: refactoring domain / bridge boundaries, tightening types, and expanding domain, Rust and browser regression tests.
- **Content & i18n**: new resident species on the shared pixel grid, translation coverage, and documentation fixes.

### Before opening a PR

1. Fork the repo and create a topic branch (`fix/...`, `feat/...`, `docs/...`).
2. Keep the change focused — small, reviewable PRs land fastest.
3. Run `npm run check` and, for UI or browser changes, `npm run test:browser`. For art changes also run `npm run check:art` / `npm run check:logo`.
4. Edit pixel art in `src/app/theme/art.ts` (or `logo.ts`) and re-export with `scripts/gen-pixel-pack.mjs` / `scripts/gen-logo.mjs`; don't hand-edit generated WebP/PNG files.
5. Respect the documented boundaries: species rules live in `src/app/domain/species.ts`, habitat mapping in `habitat.ts`, scenery schemes in `scenery-design.ts`, and native capabilities stay minimal.
6. In the PR description, explain **what changed, why, and how you verified it**; attach before/after screenshots for visual changes.

Be kind and constructive in issues and reviews. If you're unsure whether an idea fits, open an issue first — discussion is cheap.

## License

Released under the [MIT License](LICENSE). By submitting a pull request, you agree that your contribution is licensed under MIT as well. Third-party dependencies, self-hosted fonts (SIL OFL), and Open-Meteo data (CC BY 4.0) carry their own terms — see [docs/CREDITS.md](docs/CREDITS.md).
