# Lantern Tide v0.2.2

v0.2.2 grows the desktop reef from an aquarium that reflects your computer into a small waterside place you can return to: focus sessions, Tide Audio, a Species Codex and evolution, a DIY scenery studio, bilingual UI, and a little fish that speaks locally first.

## Downloads

| Platform | File | Notes |
| --- | --- | --- |
| macOS (Apple Silicon, arm64) | `潮汐窗_0.2.2_aarch64.dmg` | macOS 12+, drag the app into Applications |
| Windows (x64) | `潮汐窗_0.2.2_x64-setup.exe` | NSIS installer (32-bit shell, installs the 64-bit app); requires WebView2 Runtime |
| Checksums | `SHA256SUMS.txt` | Attached to the Release; verify with `shasum -a 256` / `certutil -hashfile SHA256` |

## Important: unsigned builds

These binaries are **not code-signed** and **not notarized** (no Apple Developer / Authenticode certificate), so your operating system will warn on first launch. This is expected, not malware. Only download from this repository's Releases page.

- **macOS**: if you see *"cannot be opened because the developer cannot be verified"*, go to **System Settings → Privacy & Security → Open Anyway**, or right-click the app → **Open**, or run `xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"`.
- **Windows**: on SmartScreen, choose **More info → Run anyway** (or unblock the installer in Properties first).

Full instructions: [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/release/INSTALL.md).

## Highlights

### 1. System-following, live-switchable language

On first launch Lantern Tide reads the OS preferred-language list: Chinese systems use Simplified Chinese, English systems use English, and other languages fall back to English. Settings offers **System / 简体中文 / English**. Wired UI copy updates in open windows immediately without restarting or clearing the tank, focus timer or form state. User input, clipboard content, filenames and model replies are never auto-translated.

### 2. Tide Focus, Golden Morsels and Tide Glow

- Click the tank clock or press `T` to open Tide Focus: 15 / 25 / 50 minutes, pause, resume and early end; one session at a time.
- Completing a session drops a Golden Morsel from the Dragon Gate. The first four completions each day add 25% Tide Glow; reaching 100% unlocks the permanent **Gold Scale** look. Later sessions that day still show the morsel but do not add more progress.
- Tide Glow and Gold Scale belong to the tank and survive resident changes. Golden Morsels never change the koi's 15 / 40 / 60 minute growth or the one-hour Dragon Gate requirement.

### 3. Tide Audio: a local five-track Web Audio mixer

Five procedural tracks: **Deep Current, Rain on Water, Bubble Drift, Warm Noise and Sparse Keys**. There are five presets (Fine water, Deep sea, Rain night, Writing, Warm light), master volume, a Warm Noise source choice (campfire / tape) and an interaction-accent switch. `M` toggles audio and `Shift M` opens Settings, where the mixer lives. Everything is synthesized locally — no bundled audio, no microphone access — and sound stays off by default.

### 4. Species Codex, evolution and custom workshop

A dedicated Species Codex window adds four sections:

- **Species Codex**: 8 system species lines, 28 forms, 4 branching lines and 11 achievements, with unlock conditions, form previews, compatible perches and evolution routes in one place.
- **My Waters**: manage names, entering / leaving the tank, archiving, care focus, branch selection, old-form echoes and version migration. Individuals keep evolution level Lv.1–5, actual body size, vitality / spirit / affinity traits and append-only evolution history across forms. Evolution always needs player confirmation. A ready queue evolves residents sequentially rather than changing several at once.
- **Creation Workshop**: import PNG / WebP / JPEG and run local cutout, 16-colour quantisation and three-frame generation; use a deterministic rule-based starter; or draw in a 32×32 16-colour editor. Build 2–5 forms with finite evolution conditions, publish immutable versions, migrate individuals deliberately, and export / import local `.tidespecies` packages. External image generation is optional and only runs after explicit confirmation and a click; returned images are still pixelised locally first.
- **Scenery Studio**: see the next section.

Species, individuals, scenery schemes and the active scheme are persisted in separate SQLite records (schema v4); old saves migrate automatically without asking existing players to re-earn unlocks or koi progress.

### 5. Scenery Studio and the shipwreck

- Five starter schemes — Default Reef, Kelp Courtyard, Dusk Coral, Jade Shallows and Shipwreck Cove — with four water themes.
- Add six built-in props (shell, starfish, pebble, grass, coral branch, tide lantern), up to 24 decorations per scheme. Import local images into three-frame custom props, then place them repeatedly with integer scale, flip and front / back layer controls.
- The conch, west / east dragon pillars and shipwreck can be moved, disabled or restored; the shipwreck also supports front / back layering, 1× / 2× scale and flip. Disabling the conch removes its drawing, hit area and chat entry together; moving or disabling pillars updates the Pond's coiling targets.
- The cave, left kelp, pink coral and top Dragon Gate stay fixed so perch geometry, clipped hide animations and the ascension ceremony remain intact.
- Schemes live in local SQLite and support `.tidescenery` export / import. Imports accept only constrained JSON, three PNG frames and known object types, and still require **Save & apply** before affecting the tank.

### 6. Tide Shelf drops, Tide Palette and shortcuts

- Drop local files directly onto the tank and Tide Shelf slides out to catch them as file references. Folders, hidden items, symlinks and app bundles are skipped. Dropping does not copy bytes; **Stage copy** remains an explicit action.
- Tide Palette adds `C` for clipboard history, `Ctrl/⌘ K` for actions, `T` for focus, `G` for Tide Shell, `S` to toggle Tide Shelf and `?` for actions. Shortcuts work only while the tank window is focused; they are not system-wide global hotkeys.
- The palette searches clipboard history, Tide Shelf files and common actions; choosing a clipboard entry writes it back to the system clipboard.

### 7. Fish inner voice and clipboard quick actions

- **Fish inner voice** is enabled in local mode by default: at most once a day in the evening, after the tank has been open for at least 10 minutes, using a deterministic bilingual state machine and templates with no network call.
- **Let Tide Shell polish the line** is off by default. Only when explicitly enabled and Tide Shell is configured does it attempt one model call, sending only allowlisted coarse categories (weather, busy band, focus band, open-time band, file-drop band, koi stage and whether A-Yao is unlocked). It never sends clipboard text, filenames, paths, window names, processes or chat content. Failed, slow or invalid output — numbers, links, emails, privacy words, wrong language or excessive length — falls back to the local sentence.
- **Clipboard quick actions** are off by default and currently depend on the macOS plain-text watcher. Newly copied errors, English passages or long text can raise a small bubble that does not preview the content. Only after a click is that entry sent to Tide Shell to explain / translate / summarise, with a successful result written back to the system clipboard. There is no automatic paste, no new chat session, and no logging or daily-summary access.

### 8. Typing Plankton

Optional **Typing Plankton** is off by default and currently macOS-only. After macOS Accessibility permission, the native layer counts about 500 ordinary input actions while the tank is visible and in water mode, then sends one text-free plankton event to the surface. It never records key codes, characters, modifier values or input text and never goes online. Turning the switch off clears the in-memory count immediately.

### 9. Carried over from v0.2.1

- Five-dimensional habitat mapping remains: CPU current, memory pressure, temperature / thermal state, battery tide and disk reef reserve; unknown readings stay neutral and never become zero.
- The permanent **Prepare Leap of the Dragon Gate** replay remains available, along with dark styling, reduced motion, feeding, perches, night rest and the full ascension flow.
- The Tide Glow progress animation now uses `transform` only, avoiding layout jitter.

## Privacy & boundaries

- No telemetry and no background location. City weather is fetched only on a manual query; every model request is either user-initiated or explicitly enabled.
- Tide Shell conversations and images stay in memory and disappear when the window closes; SQLite stores no conversations.
- File drops, local Typing Plankton and local fish whispers never upload filenames, paths, key values or clipboard content.
- Clipboard history remains unencrypted in local SQLite (`0600`) and can be paused, cleared or deleted item by item.
- Optional image generation and whisper polish reuse the user's own configured Tide Shell endpoint. Without configuration, permission or a working call, local editing, local whispers and the rest of the app keep working.
- The anonymous social bottle remains a separate, deferred concept and is not part of v0.2.2; there is no anonymous stranger UGC or social backend.

## Known limitations

- No code signing or notarization yet. The Windows installer is produced by CI and has **not yet been verified end-to-end on physical Windows hardware**; Linux builds are not verified.
- Typing Plankton is macOS-only and needs Accessibility permission. Windows clipboard text monitoring / write-back, Windows file pickup in Tide Shelf, and Linux clipboard / memory purge are still not wired up.
- System-wide global hotkeys and automatic paste remain disabled; Tide Palette shortcuts work only while the tank window is active.
- The 28 codex forms are distinct procedural variants over the shared pixel bases, not 28 separately commissioned hand-drawn final sprites. Custom species are local-only with `.tidespecies` exchange; there is no online gallery or market.
- Scenery Studio cannot move the cave, kelp, pink coral or top Dragon Gate because they are bound to perch routing, clipped animations and the ascension flow.
- Language switching covers the core tank, Settings, Tide Shell and new quick panels; complete English coverage for Species Codex, Scenery Studio and some detail copy is still being filled in.
- Fish-whisper model polish needs Tide Shell configured first; clipboard quick actions do not appear proactively on platforms without a clipboard watcher.
- Automatic Dock avoidance on macOS is still pending. Temperature / thermal state and battery availability depends on platform and sensors; missing data remains unknown.
- Model replies and images go to the service you configure and are governed by that service's terms and billing; Lantern Tide cannot guarantee zero provider-side logging.

## Documentation

- [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/release/INSTALL.md) · [Release process](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/release/RELEASING.md)
- [Species evolution](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/SPECIES_EVOLUTION.md) · [Scenery Studio](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/SCENERY_STUDIO.md) · [Behavioral loop](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/BEHAVIORAL_LOOP.md) · [Localization design](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/I18N.md)
- [Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/wiki/en/Home.md) · [中文 Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/wiki/Home.md) · [Architecture](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/ARCHITECTURE.md) · [Privacy & credits](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/docs/CREDITS.md)

## License

[MIT License](https://github.com/embarce/desktop-fish-tank/blob/v0.2.2/LICENSE).

**Full Changelog**: [v0.2.1...v0.2.2](https://github.com/embarce/desktop-fish-tank/compare/v0.2.1...v0.2.2)
