# Lantern Tide v0.2.2

- Follows the system language and adds live switching between System, Simplified Chinese and English.
- Adds Tide Focus: 15 / 25 / 50 minute sessions, pause/resume, Golden Morsels and Tide Glow progression.
- Adds Tide Audio, a local five-track Web Audio mixer with deep current, rain, bubbles, warm noise, sparse keys and five presets.
- Accepts local files dropped directly onto Tide Shelf; the native host validates and stores references only.
- Adds Tide Palette: `C` for clipboard, `Ctrl/⌘ K` for actions, `T` for focus, `G` for Tide Shell, `S` for Tide Shelf and `?` for shortcuts.
- Adds a Fish Inner Voice switch. Local mode uses a deterministic bilingual state machine and templates; only an explicit “Let Tide Shell polish the line” opt-in attempts a model call. That call receives only allowlisted coarse bands (weather kind, busy level, focus band and open-time band), never clipboard text, filenames, paths, window names, processes or chat content. Invalid, unavailable or failed model output falls back to the local sentence.
- Adds optional clipboard quick actions: newly copied errors, English passages or long text can be sent to Tide Shell only after a click, with the result written back to the clipboard.
- Adds optional Typing Plankton: after macOS Accessibility permission, about 500 ordinary input actions produce one milestone without storing keys or text.
- Preserves the existing fish school, Dragon Gate, Species Codex, scenery studio and reduced-motion behavior.

The anonymous social bottle concept remains a separate, deferred document and is not part of v0.2.2. System-wide global hotkeys and automatic paste remain disabled; Tide Palette shortcuts currently work while the tank window is active.
