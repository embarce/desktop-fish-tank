# Lantern Tide v0.2.1

A patch of reef water that answers what your computer is doing — v0.2.1 splits CPU, memory, temperature / thermal state, battery and free disk space into five natural phenomena instead of a row of numbers.

## Downloads

| Platform | File | Notes |
| --- | --- | --- |
| macOS (Apple Silicon, arm64) | `潮汐窗_0.2.1_aarch64.dmg` | macOS 12+, drag the app into Applications |
| Windows (x64) | `潮汐窗_0.2.1_x64-setup.exe` | NSIS installer (32-bit shell, installs the 64-bit app); requires WebView2 Runtime |
| Checksums | `SHA256SUMS.txt` | Attached to the Release; verify with `shasum -a 256` / `certutil -hashfile SHA256` |

## Important: unsigned builds

These binaries are **not code-signed** and **not notarized** (no Apple Developer / Authenticode certificate), so your operating system will warn on first launch. This is expected, not malware. Only download from this repository's Releases page.

- **macOS**: if you see *"cannot be opened because the developer cannot be verified"*, go to **System Settings → Privacy & Security → Open Anyway**, or right-click the app → **Open**, or run `xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"`.
- **Windows**: on SmartScreen, choose **More info → Run anyway** (or unblock the installer in Properties first).

Full instructions: [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/release/INSTALL.md).

## Highlight: five-dimensional habitat mapping

v0.2.1 adds a shared `HabitatState` domain layer. Visuals, creature behaviour, scenery and status copy all consume that one derived state, with hysteresis, consecutive confirmation and stale-field fallback so readings do not flicker around thresholds.

| Real reading | What happens in the water | Main boundary |
| --- | --- | --- |
| CPU load → current | Horizontal flow lines, surface refraction, breathing-bubble cadence, swim speed / turn rate and kelp motion | CPU means “busy”, never temperature |
| Memory load → pressure / haze | Low-alpha pixel haze, slow larger crevice bubbles, tighter schooling and more hiding by octopuses | Feeding, clicks and perch capacity do not change |
| CPU/SoC temperature or OS thermal state → warmth / boiling | Warm overlay, 1→3→5 bottom vents, continuous bubble columns, surface pops, side steam and heat avoidance | Only a trusted temperature or public thermal state triggers it; missing data stays neutral |
| Battery / charging → tide | Low battery lowers the refraction band and swim speed; charging adds rising mint-gold motes to show the tide returning | Desktops or missing batteries trigger nothing; charging speed is never invented |
| Free disk space → reef-bed reserve | Sand shimmer and pearl highlights step down as space gets tight; fish, feeding and evolution are unaffected | Uses free space across all volumes, not one partition's used percentage |

### Platform sources and unknown values

| Reading | macOS | Windows | Linux |
| --- | --- | --- | --- |
| CPU / memory / free disk | `sysinfo` | `sysinfo` | `sysinfo` |
| Device temperature | No numeric reading; uses OS thermal state | Unknown | Trusted CPU / SoC / package `hwmon` or `thermal_zone` sensors only |
| OS thermal state | `NSProcessInfo.thermalState` | Unknown | Unknown |
| Battery and AC state | `pmset -g batt` | `GetSystemPowerStatus` | `/sys/class/power_supply` |
| Fan percentage (optional) | Unknown | Unknown | Only when a `fan*_input` has a trusted matching `fan*_max` |

Missing, denied, unsupported or failed readings are always `null`; they never appear as 0% and never trigger their visual. The **System status** card in Settings still shows real values and sources, and the status plate exposes details on click / hover. Turning off **React to system status** keeps the tank calm while preserving the readings.

### More restrained water direction

- A single bubble director manages breathing, current, crevice, heat-vent and click / feeding bubbles with a normal hard cap of 64 and a reduced-motion cap of 24; reduced motion also lowers speed and removes steam movement and warm-pulse animation.
- Memory haze, warm overlays and steam use `source-atop` over existing pixels only, keeping the desktop background transparent.
- Temperature, low battery and disk-space changes speak only after confirmed state transitions and hysteresis; stale fields ease back to neutral without false recovery messages.
- Browser preview accepts mock parameters such as `?temp=&thermal=&battery=&charging=&disk=` and labels them clearly as preview values rather than real hardware readings.

## Also improved

- **Replay Leap of the Dragon Gate permanently**: after A-Yao is unlocked, Settings gains **Prepare Leap of the Dragon Gate**. It prepares the current roster with a koi and lights the gate prompt, so returning to the tank replays the full leap, fireworks and banner without another hour-long wait. The koi's own progress and normal timer remain intact.
- **Safer release workflow**: **Release (unsigned)** in GitHub Actions now supports `workflow_dispatch` and validates that the requested tag matches `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`; a mismatch fails before any build starts.
- **Cross-platform build cleanup**: unused imports and `dead_code` warnings on Windows / non-macOS targets were removed to keep release builds clean.

## Known limitations

- No code signing or notarization yet (see above).
- The Windows installer is produced by CI and has **not yet been verified end-to-end on physical Windows hardware**.
- macOS exposes thermal state but not a numeric CPU temperature; Windows does not yet expose temperature or thermal state; Linux temperature depends on trusted `sysfs` sensors and stays unknown otherwise.
- Battery, temperature and disk fields remain independent; an unknown field never disables other real dimensions.
- Automatic Dock avoidance, Windows clipboard text monitoring / write-back, Windows file pickup in Tide Shelf, and Linux clipboard / memory purge are still not wired up; the UI reports these honestly.
- Local clipboard history is stored unencrypted in SQLite (`0600`); city weather is fetched only when requested manually.

## Documentation

- [Installation & running](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/release/INSTALL.md) · [Release process](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/release/RELEASING.md)
- [Hardware readings → underwater world](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/HARDWARE_MAPPING.md) · [Leap of the Dragon Gate](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/EVOLUTION.md)
- [Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/wiki/en/Home.md) · [中文 Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/wiki/Home.md) · [Architecture](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/ARCHITECTURE.md) · [Privacy & credits](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/CREDITS.md)

## License

[MIT License](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/LICENSE).

**Full Changelog**: [v0.2.0...v0.2.1](https://github.com/embarce/desktop-fish-tank/compare/v0.2.0...v0.2.1)
