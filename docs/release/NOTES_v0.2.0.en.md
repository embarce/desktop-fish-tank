# Lantern Tide v0.2.0

A little window that shows what your computer is doing, and a patch of water you can pause and watch — now with a **Magic Conch** resting on the reef that actually answers back.

v0.2.0 is built with Tauri 2, TypeScript and Canvas; every pixel is still drawn procedurally in code, with no commissioned or third-party character assets. We kept three rules close: the conch lives in the tank, the conversation happens in one small window, and its powers stay bounded. This is a small object in your desktop water, not a chat app bolted onto the aquarium.

## Downloads

| Platform | File | Notes |
| --- | --- | --- |
| macOS (Apple Silicon, arm64) | `潮汐窗_0.2.0_aarch64.dmg` | macOS 12+, drag the app into Applications |
| Windows (x64) | `潮汐窗_0.2.0_x64-setup.exe` | NSIS installer (32-bit shell, installs the 64-bit app); requires WebView2 Runtime |
| Checksums | `SHA256SUMS.txt` | Attached to the Release; verify with `shasum -a 256` / `certutil -hashfile SHA256` |

## Important: unsigned builds

These binaries are **not code-signed** and **not notarized** (no Apple Developer / Authenticode certificate), so your operating system will warn on first launch. This is expected, not malware. Only download from this repository's Releases page.

- **macOS**: if you see *"cannot be opened because the developer cannot be verified"*, go to **System Settings → Privacy & Security → Open Anyway**, or right-click the app → **Open**, or run `xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"`.
- **Windows**: on SmartScreen, choose **More info → Run anyway** (or unblock the installer in Properties first).

Intel Macs need Rosetta 2 or a locally built x86_64 package. Full instructions: [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/release/INSTALL.md).

## Highlight: Magic Conch

- **On the reef**: an original 20×16 golden, two-frame conch sits on the left foreground sand, with a generous 40×40 hit box that clears the cave, kelp, pink coral and dragon pillars. Hover reads `神奇海螺 · 轻点问一句`; a transparent focusable button provides keyboard and screen-reader access. When configured and reachable, the mouth occasionally glints one gold pixel; while answering it stays gently lit. Tapping it never ripples the water or startles the fish.
- **One 380×500 window**: frameless, centred by default so the tank never covers it, following the tank's always-on-top state. Tapping the conch again only summons and focuses the existing window — never a second one. Closing ends the conversation: no confirmation dialog, no session restore.
- **Bring your own endpoint**: point it at any OpenAI-compatible http/https `/v1` base URL (default `https://api.openai.com/v1`). The API Key can be left empty for local unauthenticated servers; when set, release builds store it in the OS credential store (macOS Keychain, Windows Credential Manager, Linux Secret Service), while dev builds use a `0600` local file to avoid repeated ad-hoc signing prompts. An empty key field keeps the saved key; changing the Base URL requires re-entering it so an old key is never sent to a new address.
- **Models without guesswork**: **Read models** fetches `/models` from your endpoint and auto-selects a candidate (full catalogues from aggregators like OpenRouter are handled); you can also type a model ID by hand, or leave it blank to pick the first available model automatically.
- **Simple parameters**: answer length (`max_tokens`, 64–8192, default 2048) and temperature (`temperature`, 0–2, blank uses the service default) are configurable in Settings. If a reply is cut short by the length limit, a **Continue** button appears beneath it.
- **Text + images**: attach or paste up to 3 images, each compressed to ≤1 MB and sent alongside your text. Replies stay plain text — no HTML or Markdown parsing — with a one-tap copy action.
- **Short, quiet turns**: no fixed persona or system prompt, no automatic injection of weather, system readings, clipboard, filenames, residents or app identity. Context is capped at the latest 10 messages / 8,000 characters; one request at a time, cancellable, with late responses discarded. Errors come with a concrete next action and no automatic retries. Closing drops messages and drafts from memory; SQLite gains no tables and no conversation is ever persisted.

The browser preview offers a clearly labelled demo state only — it never accepts a real key or calls an external API. The CSP still blocks direct model domains from the webview; all outbound HTTPS is made by the native layer. Full design and security boundaries: [docs/CONCH.md](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/CONCH.md).

## Carried over & improved

- Everything from v0.1.0 remains: raise a koi for 60 minutes of open-tank time to leap the Dragon Gate and unlock the guardian dragon *Ayao*, live single / single-species / mixed resident selection, interactive cave / kelp / coral perches, dragon pillars and system-aware water mood, pixel clock and companion counters, Tide Shelf file staging, hideable toolbar and window pin-level.
- Release artifacts now include a generated `SHA256SUMS.txt` and fail if expected files are missing; Chinese and English Wiki, FAQ and Features pages are updated.

## Known limitations

- No code signing or notarization yet (see above).
- Custom Base URLs accept any http/https address: plain HTTP transmits your key (if set) and conversation in the clear, and your content is handled under the policies of the service you choose. Lantern Tide never stores conversations, but cannot guarantee zero logging on the provider side. Only enter endpoints you trust.
- Replies arrive as a whole rather than streaming token by token; compatibility with `max_tokens`, `temperature` and image inputs varies across providers, and unsupported combinations surface an actionable error.
- Windows clipboard text monitoring / text write-back, Windows file pickup in Tide Shelf, and Linux clipboard / memory purge are not wired up yet; the UI reports these honestly instead of faking data.
- Automatic Dock avoidance on macOS is still pending.
- The Windows installer was cross-compiled from macOS and has **not yet been verified on physical Windows hardware**.
- Local clipboard history is stored unencrypted in SQLite (`0600`); it can be paused or cleared in Settings. City weather is only fetched when requested manually — no background location or implicit upload.

## Documentation

- [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/release/INSTALL.md) · [Release process](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/release/RELEASING.md) · [Magic Conch design](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/CONCH.md)
- [Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/Home.md) · [Features](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/Features.md) · [FAQ](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/FAQ.md) · [Development](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/Development.md)
- [中文 Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/README.md) · [Architecture](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/ARCHITECTURE.md) · [Privacy & local data](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/CREDITS.md)

## License

[MIT License](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/LICENSE).

**Full Changelog**: [v0.1.0...v0.2.0](https://github.com/embarce/desktop-fish-tank/compare/v0.1.0...v0.2.0)
