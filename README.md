<p align="center">
  <img src="docs/art/logo.png" alt="Lantern Tide · 潮汐窗 — tide lantern emblem and porthole app icon" width="600" />
</p>

<h1 align="center">Lantern Tide · 潮汐窗</h1>

<p align="center"><em>A small pixel reef that lives in the corner of your desktop.</em></p>

<p align="center">
  <a href="https://tauri.app"><img src="https://img.shields.io/badge/Tauri-2.0-54B9D3?logo=tauri&logoColor=white" alt="Tauri 2" /></a>
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/version-0.2.3-E9C47A" alt="version 0.2.3" />
  <a href="docs/release/INSTALL.md"><img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20(unsigned)-A8BBC5" alt="platform" /></a>
  <a href="#contributing"><img src="https://img.shields.io/badge/PRs-welcome-8CD9D1" alt="PRs welcome" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-E9C47A.svg" alt="License: MIT" /></a>
</p>

<p align="center">English | <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <img src="docs/screenshots/tank-preview.png" alt="Lantern Tide: deep-sea glass HUD, guardian dragon A-Yao and a fish school swimming out into the transparent band above the tank, corner clock card and single-row status bar" width="640" />
</p>
<p align="center"><sub>2× preview (simulated desktop backdrop and readings): the school and guardian dragon A-Yao rise out of the tank into the transparent activity band; the clock card sits at the top right, the single-row status bar at the bottom.</sub></p>

Lantern Tide is a transparent, desktop-corner aquarium built with **Tauri 2**, **TypeScript**, and **Canvas**. A small procedural pixel reef sits over your wallpaper with a school of fish, turtles, octopuses, original pixel swimmers, the dragon-seed koi, an optional guardian dragon *A-Yao*, a breathing clam, a seahorse, weather and a live clock; a **transparent activity band** above the tank lets daytime residents surface for a little while and swim over your desktop before slipping back in. Rust samples local system state and owns persistence; the scene is drawn from `src/app/theme/art.ts` and exported as a 25-slot WebP pack. The brand marks — a 16×16 tide-lantern emblem and a 32×32 porthole app icon — are generated pixel by pixel in `src/app/theme/logo.ts`.

All artwork is original, procedurally drawn pixel art. No commissioned commercial assets and no copied anime or game characters.

## A look inside

<table>
  <tr>
    <td align="center" width="50%"><img src="docs/screenshots/clipboard-conch.png" alt="Copying text lights up the conch and pops a bubble asking whether to ask the Tide Shell" /><br /><sub>Copy a passage: the conch lights up and asks “Ask the Magic Conch about this?”</sub></td>
    <td align="center" width="50%"><img src="docs/screenshots/settings.png" alt="Daily & Settings window with deep-sea glass panels, ocean-blue switches and grouped sidebar" /><br /><sub>Daily &amp; Settings · deep-sea glass panels and ocean-blue interaction</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/species.png" alt="Species Codex window with the species library, growth forms and individual panel" /><br /><sub>Species Codex · library, individuals and workshop</sub></td>
    <td align="center"><img src="docs/screenshots/conch.png" width="300" alt="Tide Shell standalone 380×500 chat window" /><br /><sub>Tide Shell · standalone 380×500 chat window</sub></td>
  </tr>
</table>

## Highlights

- **Living reef & residents** — single resident or a small school (same species or mixed up to 6 species), including fish, turtles, octopuses, original swimmers, the extra dragon-seed koi, and the optional guardian dragon *A-Yao*. Residents school, burst-and-glide, feed selectively, hide when startled, and occupy the cave, kelp and pink-coral perches. Hovering near the water makes bold fish look over and escort a sweeping pointer; clicking a name tag makes that resident turn and flick its tail; long-unfed residents glance up and gather at the surface. After dark nobody sleeps: the tank switches to **night sail** — the warm lamp comes up, the pace slows, and the fish stay in the water with you. Settings sync live to open tank windows.
- **Transparent activity band** — between the top notice strip and the tank sits a fully transparent 40-logical-pixel band (80 px in the standard window). The canvas extends up into it and shares the same physics and pixel coordinates as the tank: small fish, the koi, swimmers, turtles and octopuses surface now and then, while A-Yao keeps his full long body through one smooth arch — rise, glide, diagonal dive — before coiling round a pillar or cruising again. Nothing is clipped or folded at the waterline. At night or with **Reduce motion** on, no new trips start and anyone already up returns to the water. The band takes no clicks: the native desktop window passes pointer events through the whole strip to whatever sits behind the tank, pauses pass-through while a sheet is open, and the standalone client page does not render the band at all.
- **Quiet notices: fish whispers and the conch bubble** — the daily *fish inner voice* whisper is anchored to the fish that speaks, stays inside the visible tank, flips its tail at either edge, appears one at a time and never blocks clicks on the scene. With **Clipboard quick actions** on, copying a passage lights the Tide Shell with a slow champagne-gold halo and pops a small bubble above it: “Ask the Magic Conch about this?” — English passages offer a translation, errors an explanation, long passages the key points, and any other ordinary text gets a gentle invitation; **nothing is sent until you click Ask**, and the answer is written back to the clipboard. Secrets, bare URLs, bare numbers and tiny fragments stay private; dismissing the bubble, letting it time out or switching the setting off clears the halo, and the prompt gives way to both the discovery hint and fish whispers. A quiet status chip beside the shell (Connected / Not set up / Needs check / Answering…) and an explicit **Open Tide Shell** toolbar button (`G`) keep the entry discoverable.
- **A calm HUD in deep-sea glass** — the clock now lives in the top-right corner as a small glass card with the date and focus state: click it to open Tide Focus, and while a session runs or is paused the card shows a clear status line and progress bar; the Dragon Gate and the client view hide it. CPU / GPU / memory / network merge into one slim status bar below the tank — four items in a row on wide windows, network wrapped onto two lines in the pet window — keeping neutral type for low load and using champagne gold or coral only at mid / high load. The whole tank and every panel share one deep-sea glass language: `--abyss-*` navy surfaces, ocean blue for interaction, champagne gold only for rewards and highlights, coral only for attention; 8–12 px radii, hairline borders and soft shadows, system UI type for body copy with the pixel face kept for tiny labels, and every state keeps a text or icon cue. `prefers-reduced-motion` and the in-app **Reduce motion** setting are respected throughout.
- **Dragon Gate & replay** — the koi starts as a fry, grows into a carp and gold koi at 15 / 40 open-tank minutes, and becomes ready at one hour. Click the gate to begin the leap, fireworks and A-Yao unlock. Once unlocked, **Prepare Leap of the Dragon Gate** in Settings lets you replay the ceremony without another hour-long wait.
- **Species Codex & evolution** — a dedicated Species Codex window with 8 system species lines, 28 forms and 4 branching lines, plus 11 achievements. Individuals carry evolution level Lv.1–5, body size, vitality / spirit / affinity traits, care focus, immutable history and old-form appearance echoes. Evolution is always confirmed by the player; ready residents can run as a sequential ceremony queue.
- **Custom species workshop** — import PNG / WebP / JPEG and process it locally into a three-frame pixel sprite, start from a deterministic rule-based generator, or draw on a 32×32 16-colour editor. Build 2–5 forms with finite evolution conditions, publish immutable versions, migrate individuals deliberately, and export/import local `.tidespecies` packages. An external image model is optional and only runs after an explicit confirmation and click.
- **Scenery Studio** — five starter schemes, four water themes, six built-in props, local custom three-frame props, up to 24 decorations, and movable/toggleable conch, dragon pillars and shipwreck (the wreck also switches front/back layer, scale and flip). Save and apply schemes to the live tank, or export/import `.tidescenery` files. The ecological cave, kelp and coral spots and the Dragon Gate stay fixed.
- **System-aware water** — CPU drives current, memory drives pressure and haze, trusted CPU/SoC temperature or OS thermal state drives warmth and boiling bubbles, battery drives tide, and free disk space drives the reef-bed shimmer. Missing readings stay neutral; unknown is never rendered as zero. Click the status plate for real values and sources, or turn **React to system status** off in Settings.
- **Tide Shell, Tide Focus & Tide Audio** — click the golden conch on the reef or press `G` for an independent 380×500 chat window. Configure any OpenAI-compatible `http/https` endpoint, discover models, set answer length and temperature, and attach up to three images; API keys live in the OS credential store in release builds, and conversations are memory-only with nothing from the tank, clipboard or system injected automatically. Tide Focus runs 15 / 25 / 50 minute sessions from the clock; completing one drops a Golden Morsel from the Dragon Gate and adds 25% Tide Glow (the first four completions per day count, up to 100% and the permanent Gold Scale). Tide Audio is a five-track local Web Audio mixer — Deep Current, Rain on Water, Bubble Drift, Warm Noise and Sparse Keys — with master volume, five presets, warm-noise character and interaction accents. Sound remains off by default.
- **Tide Shelf, Tide Palette & quick actions** — Tide Shelf combines clipboard history and a file-reference tray, accepting native local file drops; dropped files are validated and stored as references only, and copying bytes still requires an explicit **Stage copy** action. Tide Palette and shortcuts (`C`, `Ctrl/⌘ K`, `T`, `G`, `S`, `?`) gather clipboard, files and actions in one panel, and the right-click menu gathers every tank action from feeding and water to focus, mixer and window level in one place.
- **Language & quiet extras** — core UI copy follows the system language or switches live between Simplified Chinese and English without auto-translating user content. The daily fish inner voice uses deterministic bilingual local templates by default; **Let Tide Shell polish the line** is an explicit opt-in that sends only allowlisted coarse bands. Optional Typing Plankton needs no extra system permission: it reuses the clipboard watcher and drops a speck onto the water every 5 copied text snippets, counting only in memory.
- **Brand & palette** — the new **tide lantern** mark: a warm golden lantern floating over reef-cyan tide lines on a deep-sea tile. The app icon is the same lantern seen through an ocean-blue porthole with pearl rivets, a coral sprig and tide waves. The emblem, favicon, Tauri desktop icons, `.icns` / `.ico` and the `docs/art/logo.png` brand board are all generated from the pixel masters in `src/app/theme/logo.ts` and checked by `npm run check:logo`. Core tokens: abyss `#081521` / `#102435` / `#18364A`, ocean `#54B9D3`, reef `#8CD9D1`, champagne `#E9C47A`, coral `#F08A72` and salt `#F2F4F1`.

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
npm run preview       # local preview of the production build (screenshots and visual checks)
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
| Drag the top-left brand badge, or press-and-drag blank tank / toolbar space | Move the window |
| **Collapse / expand tools** at the right end of the status bar | Fold or unfold the bottom toolbar (remembered) |
| Bottom toolbar | Feed, sound, Tide Shelf, open Tide Shell, window level, Species Codex, standalone tank page, Settings, stow tank |
| Click the top-right clock | Open Tide Focus; while running, the card shows the remaining time and a progress bar |
| Right-click the tank | Full action menu: feed, sound, water, time, weather, Species Codex, focus, mixer, Tide Shell, Tide Shelf, client page, window level, Settings, collapse toolbar, stow tank and more |
| Hover / click resident, scenery, water or perch | Identify, ripple / bubbles, invite or release a resident |

The pin button toggles the tank between floating above normal windows and the normal window level. Automatic Dock avoidance on macOS is still pending.

## Project Layout

```text
src/app/domain/          Pure habitat, species/evolution, scenery, focus, sound, daily-fish, interaction and tank physics rules
src/app/theme/           Procedural pixel engine (art.ts), species/scenery art and brand marks (logo.ts)
src/app/render/          PixiJS atmosphere layer
src/app/i18n.ts          Typed Chinese/English messages plus legacy live DOM translation
src/components/          Tank, Tide Shelf, Settings, Tide Shell, Species Codex and Scenery Studio
src/styles/index.css     Shared deep-sea palette, derived tokens and self-hosted font variables
src/assets/art/          Exported 25-slot WebP pack (manifest + assets/art/**.webp, pack 0.5.0)
src-tauri/src/           Tauri host, metrics, SQLite, clipboard, Tide Shelf, conch, typing, weather and window logic
src-tauri/capabilities/  Minimal window capabilities
docs/                    Architecture, PRD, release notes, privacy, mapping, species, scenery, interaction and validation docs
tests/                   Domain unit tests + Playwright DOM interaction tests
scripts/                 Pixel pack, logo and desktop launch helpers
```

Architecture decisions and boundaries live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); product and interaction design in [docs/PRD.md](docs/PRD.md), [docs/UI_REDESIGN_PLAN.md](docs/UI_REDESIGN_PLAN.md), [docs/UI_REDESIGN_IMPLEMENTATION_GUIDE.md](docs/UI_REDESIGN_IMPLEMENTATION_GUIDE.md), [docs/INTERACTION_STICKINESS.md](docs/INTERACTION_STICKINESS.md) and [docs/BEHAVIORAL_LOOP.md](docs/BEHAVIORAL_LOOP.md). Feature contracts are in [docs/HARDWARE_MAPPING.md](docs/HARDWARE_MAPPING.md), [docs/SENSING_SIGNALS.md](docs/SENSING_SIGNALS.md), [docs/WEATHER_SOURCES.md](docs/WEATHER_SOURCES.md), [docs/SPECIES_EVOLUTION.md](docs/SPECIES_EVOLUTION.md), [docs/SCENERY_STUDIO.md](docs/SCENERY_STUDIO.md), [docs/CONCH.md](docs/CONCH.md), [docs/PORTER.md](docs/PORTER.md) and [docs/I18N.md](docs/I18N.md).

## Verification

```sh
npm run check          # TypeScript + production build, domain unit tests, Rust host tests
npx playwright install chromium-headless-shell   # once, before browser tests
npm run test:browser   # rebuild, then verify visible/interactive regions
npm run desktop:build  # production desktop bundle (signed installer needs extra setup)

cargo test --lib --manifest-path src-tauri/Cargo.toml   # Rust data/clipboard/porter/weather tests
npm run check:art      # validate 25-slot pixel pack (frames, alpha, palette, size budget)
npm run check:logo     # verify exported icons match the 16px tide-lantern emblem and 32px porthole masters
node scripts/gen-pixel-pack.mjs   # re-export src/assets/art from art.ts
npm run art:logo       # re-export favicon, Tauri icons, .icns / .ico and the docs/art/logo.png brand board
```

`#[ignore]`d Rust tests touch the real system clipboard or run `/usr/sbin/purge`; run them deliberately with `cd src-tauri && cargo test --lib -- --ignored --test-threads=1` and back up your clipboard first. Coverage notes and known gaps are in [docs/VALIDATION.md](docs/VALIDATION.md).

## Privacy & Local Data

Preferences live in `aquarium.json`. Local runtime data lives in `lantern-tide.sqlite3` (WAL, mode `0600`) in the app data directory:

- `metrics_history` — 24h / 20k rows of numeric CPU, memory and disk readings.
- `clipboard_history` — macOS plain-text history, 200 items max, 64 KB each, pausable and clearable; stored unencrypted and protected by user-directory and file permissions.
- `shelf_files` — Tide Shelf references plus opt-in staged copy metadata.
- `species_state`, `species_catalog`, `fish_creatures`, `scenery_designs`, `scenery_meta` — codex snapshots, immutable species versions, individuals, schemes and the active scheme.
- `meta` — small local state such as the clipboard pause flag, focus / Tide Glow state and schema markers.

Location defaults to a one-time city-level IP lookup (can be turned off; sends your IP to ipwho.is / ipinfo.io), or you can search for any city worldwide; clicking "Allow precise location" asks the system for permission once and never tracks you in the background. Weather itself comes from Open-Meteo. There is no telemetry or implicit upload. Clipboard classification runs locally, and copied text is sent to Tide Shell only after you click the bubble button; Tide Shell conversations and images stay in memory and are never written to SQLite. Networked model paths require an explicit action or opt-in: Tide Shell chat, clicked clipboard quick actions, optional fish-whisper polish, and confirmed external image generation. Typing Plankton counts only accepted copy events in memory, never reads or stores extra clipboard content, and never goes online. The anonymous social bottle concept is still deferred and is not part of the current release. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/CREDITS.md](docs/CREDITS.md).

## Documentation

- **Releases**: [v0.2.2 release notes](docs/release/NOTES_v0.2.2.en.md) · [v0.2.1](docs/release/NOTES_v0.2.1.en.md) · [v0.2.0](docs/release/NOTES_v0.2.0.en.md) · [Installation & running (unsigned builds)](docs/release/INSTALL.md) · [Release process](docs/release/RELEASING.md)
- **Design & contracts**: [Architecture](docs/ARCHITECTURE.md) · [PRD](docs/PRD.md) · [UI redesign plan](docs/UI_REDESIGN_PLAN.md) · [Interaction stickiness](docs/INTERACTION_STICKINESS.md) · [Hardware mapping](docs/HARDWARE_MAPPING.md) · [Sensing signals](docs/SENSING_SIGNALS.md) · [Weather sources](docs/WEATHER_SOURCES.md) · [Tide Shell](docs/CONCH.md) · [Species evolution](docs/SPECIES_EVOLUTION.md) · [Scenery Studio](docs/SCENERY_STUDIO.md)
- **Wiki**: [Home](docs/wiki/en/Home.md) — [Features](docs/wiki/en/Features.md) · [FAQ](docs/wiki/en/FAQ.md) · [Development](docs/wiki/en/Development.md) · [Language index](docs/wiki/README.md)

## Contributing

**PRs are very welcome.** Whether you want to clean up code, fix a bug, improve performance, add tests, extend cross-platform support, polish pixel animation, or improve the docs, please open an issue or a pull request.

### Good places to start

- **Cross-platform gaps**: Windows clipboard text monitoring / write-back (Typing Plankton rides on the same text-copy watcher), Windows file pickup in Tide Shelf, and Linux clipboard and memory purge.
- **Desktop polish**: automatic Dock avoidance, native pass-through for the transparent activity band, multi-monitor edges, and 0.5× / 1× pixel crispness.
- **Code quality**: refactoring domain / bridge boundaries, tightening types, and expanding domain, Rust and browser regression tests.
- **Content & i18n**: new resident species on the shared pixel grid, translation coverage, and documentation fixes.

### Before opening a PR

1. Fork the repo and create a topic branch (`fix/...`, `feat/...`, `docs/...`).
2. Keep the change focused — small, reviewable PRs land fastest.
3. Run `npm run check` and, for UI or browser changes, `npm run test:browser`. For art changes also run `npm run check:art` / `npm run check:logo`.
4. Edit pixel art in `src/app/theme/art.ts` (or brand marks in `src/app/theme/logo.ts`) and re-export with `scripts/gen-pixel-pack.mjs` / `npm run art:logo`; don't hand-edit generated WebP/PNG files.
5. Respect the documented boundaries: species rules live in `src/app/domain/species.ts`, habitat mapping in `habitat.ts`, scenery schemes in `scenery-design.ts`, and native capabilities stay minimal.
6. In the PR description, explain **what changed, why, and how you verified it**; attach before/after screenshots for visual changes.

Be kind and constructive in issues and reviews. If you're unsure whether an idea fits, open an issue first — discussion is cheap.

## License

Released under the [MIT License](LICENSE). By submitting a pull request, you agree that your contribution is licensed under MIT as well. Third-party dependencies, self-hosted fonts (SIL OFL), and Open-Meteo data (CC BY 4.0) carry their own terms — see [docs/CREDITS.md](docs/CREDITS.md).
