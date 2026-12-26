# Frequently Asked Questions

Language / 语言: **English** · [简体中文](https://github.com/embarce/desktop-fish-tank/blob/master/docs/wiki/FAQ.md)

## Installation and security

### macOS says "developer cannot be verified" / "unidentified developer" — what should I do?

The published builds are **not signed with an Apple Developer certificate and are not notarized**, so macOS Gatekeeper blocks the first launch. This is the expected result of missing signing, not a virus alert. See [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/master/docs/release/INSTALL.md#english-quick-guide-unsigned-builds) for the exact steps.

### Windows shows "Windows protected your PC" or a SmartScreen warning

The installer has **no Authenticode code signature**, so SmartScreen warns on first run. Once you have confirmed the download came from this repository's Releases page, choose **More info → Run anyway**. Details are in [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/master/docs/release/INSTALL.md#english-quick-guide-unsigned-builds).

### Why not just sign the builds?

Code signing requires an Apple Developer Program membership and a Windows code-signing certificate, neither of which is configured yet. Signing/notarization is on the release roadmap. Unsigned builds contain the exact same code as this repository — they just need one extra manual approval step on first launch.

### What does Windows need to run?

Windows 10/11 64-bit plus the **Microsoft Edge WebView2 Runtime** (usually preinstalled on Windows 11; on Windows 10 the installer will prompt or you can download it from Microsoft). The macOS package is currently built for Apple Silicon (arm64); Intel Macs need Rosetta 2 or a locally built x86_64 package.

## Permissions and privacy

### Does it need Accessibility, Screen Recording or administrator rights?

No. The transparent window, always-on-top behavior and dragging are implemented with Tauri windows and native events, without requesting Accessibility or Screen Recording permission. "Purge memory" only attempts a system purge when permitted; it never shows an administrator prompt.

### Does it upload my files, clipboard or system information?

No. System sampling, clipboard history and the Tide Shelf all stay in local SQLite. Network access happens only when you **manually look up a city's weather** in Settings, which queries Open-Meteo for that city — no background geolocation and no implicit upload. See [CREDITS.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/CREDITS.md) for the weather service terms.

### Where is local data stored, and how do I uninstall completely?

| Platform | Data directory |
| --- | --- |
| macOS | `~/Library/Application Support/studio.lanterntide.aquarium/` |
| Windows | `%APPDATA%\studio.lanterntide.aquarium` |

The directory contains `aquarium.json` (preferences) and `lantern-tide.sqlite3` (history and progress). After uninstalling the app, delete this directory to remove all data. Clipboard history is stored in plain text; pause or clear it in Settings if you handle sensitive content.

## Usage and timing

### How is the dragon koi's 60 minutes counted?

Only while the **tank window is open, not hidden, the Tide Shelf is closed, and the page is visible**. Closing the app, hiding the tank or opening the Tide Shelf pauses the timer. Timer delays caused by machine sleep are not backfilled (each increment is capped at 2 seconds). Progress is flushed every 30 seconds and on state changes, so an unexpected crash loses at most 30 seconds. Eligibility never expires, and unchecking the dragon koi freezes progress. See [EVOLUTION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/EVOLUTION.md).

### Why are some features unavailable on Windows?

Windows builds include the file write-back and clipboard modules, but plain-text clipboard monitoring/write-back, Windows file pickup in the Tide Shelf, Linux clipboard and memory purging are still unwired; the UI reports this honestly rather than faking values. Current platform coverage is tracked in [VALIDATION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/VALIDATION.md) and [PORTER.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/PORTER.md).

### Can I change the pixel fish or add a species myself?

Yes. Pixel art is drawn directly in `src/app/theme/art.ts`, with export scripts under `scripts/` and validation via `npm run check:art` / `npm run check:logo`. Do not hand-edit the exported WebP/PNG files. PRs are welcome — see [[Development|Development & contributing]].
