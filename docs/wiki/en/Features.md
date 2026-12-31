# Features Guide

Language / 语言: **English** · [简体中文](https://github.com/embarce/desktop-fish-tank/blob/master/docs/wiki/Features.md)

## 1. Residents

In Settings you can choose a **single** resident or a **mixed** school (one species automatically schools together; mixed tanks support up to 6 species). Available residents include:

- Fish: clownfish, blue tang, yellow tang, pufferfish, angelfish
- Sea turtles: green sea turtle, hawksbill
- Octopuses: coral, violet, emerald
- Swimmers: Xiaoxi, A-Cheng, Taotao, and the little whale maid "Xiaojing"
- Dragon koi: a dedicated evolution species, one per tank
- Guardian dragon **Ayao**: unlocked through the Dragon Gate evolution

Setting changes sync live to any open tank window — no restart needed. See [EVOLUTION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/EVOLUTION.md).

## 2. Swimming and daily rhythm

Residents move in **burst-and-glide** cycles: a short tail flick accelerates them, then they coast along curved paths with a limited turn rate; members of the same species form loose schools. When you feed the tank, only a few hungry residents claim pellets and intercept them mid-swim, then rest briefly after eating. Clicking the water startles nearby residents into curved escape arcs, and at night they settle near the reef. Most residents have 3 animation frames and switch to a neutral frame while turning to avoid a harsh flip.

## 3. Interactive scenery

Three **perches** — the **rock cave**, the **left seaweed clump**, and the **right pink coral** — each hold one resident at a time (fish, octopuses and swimmers; sea turtles and the guardian dragon are too large to fit):

- Click an empty perch to invite the nearest eligible resident in for a while; click again and it peeks out and swims away.
- A fish startled by a click on the water ducks into nearby empty cover for 2–3 seconds; falling food lures it out early.
- Nobody sleeps at night: the lamp comes on at 21:00, the water darkens and cruising slows, while feeding, tapping and perches all work as usual. About 80 seconds after opening the tank, an idle resident may visit a perch on its own.
- Hovering identifies the scenery and its occupant; the cave clips and darkens its occupant to the opening, and seaweed sway responds to system pace, nighttime and hiding state.
- Rest the pointer on the water for 0.4 s and one or two bold residents drift over to look (1.5–3.5 s); a steady sweep earns one escort (up to 3 s); a quick swipe softly startles nearby fish (three in four seconds makes the school keep its distance). Clicking a name tag says hello: the fish turns, flicks its tail and bubbles.
- Long without food (20 / 45 / 100 visible minutes) residents glance up at the surface, gather to ask, and occasionally hop a splash; a single eaten pellet resets the clock, and hunger/growth rules never change.
- Three ways to choose a place: a one-time city-level IP lookup on first run (can be disabled), manual search of any city worldwide with up to five candidates, or clicking "Allow precise location" to ask the system for permission once; never continuous background tracking.
- Weather comes from Open-Meteo: clear / rain (1–2 fish peck rain rings every 6–10 s) / fog / snow / wind / storm (a short 4 s dive) each add light behaviour, halved in deep night; readings older than 6 hours or unknown stay neutral.

Full coordinates and copy live in [SCENERY.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/SCENERY.md).

## 4. Koi Leaping the Dragon Gate

The guardian dragon **Ayao** starts locked. Raise a **dragon koi** with 60 minutes of cumulative open-tank time (counted only while the tank is visible, not hidden, and the Tide Shelf is closed): it grows through fry → koi → golden koi. Once eligible, **click the glowing Dragon Gate** to transform it into Ayao, with fireworks and an auspicious message. Eligibility depends only on that timer — never on feeding counts, click counts or probability — and does not expire. Unchecking the dragon koi freezes progress; re-enabling it resumes from where you left off. See [EVOLUTION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/EVOLUTION.md).

## 5. System mapping and HUD

| Input | Effect |
| --- | --- |
| CPU / memory | Calm / active / urgent states that change cruising speed, mist and status text |
| Free disk space | Displays available percentage; does not drive fish state |
| Local time | Six-phase rhythm (dawn / day / dusk / evening / night / deep night): lamp at 21:00, deep-night tempo ~0.7×; fish stay awake and interactive (night sail) |
| City weather | IP coarse lookup / manual worldwide city search / authorized precise location in Settings (weather data from Open-Meteo); adds rain tint and fine rain particles |
| Uptime / companion days | HUD shows current session time, cumulative runtime and companion days; Settings shows today's time and first meeting timestamp |

Missing metrics are never faked as zero. Thresholds and edge cases are documented in [HARDWARE_MAPPING.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/HARDWARE_MAPPING.md).

The top-right toolbar can collapse/expand the right vertical bar, drag the window and hide the toolbar itself. Even while hidden you can still move the window by its drag area; see [HUD.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/HUD.md) for how to bring it back.

## 6. Feeding, sound and the Tide Shelf

- Press `F` to scatter a small pinch of food (up to 14 pellets), `M` to toggle synthesized water sound via Web Audio (off by default, no third-party audio), and `Esc` to close the Tide Shelf.
- **Tide Shelf** is a temporary tray of file references — not a clipboard history or a general file manager. It picks up file URL references from the clipboard; regular files are byte-copied only when you explicitly choose **Store a copy** (up to 24 references / 1 GiB total). References and copies are registered in SQLite and restored on restart. See [PORTER.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/PORTER.md).

## 7. Local data

Preferences live in `aquarium.json`; sampling history, plain-text clipboard history, Tide Shelf records and evolution/uptime timers all live in local `lantern-tide.sqlite3` (WAL, mode `0600`). Weather networking is limited to the chosen place and Open-Meteo requests; triggering IP lookup sends your IP to ipwho.is / ipinfo.io. No continuous background location, no implicit upload. Clipboard history is supported on macOS only, stored unencrypted, and can be paused or cleared in Settings.
