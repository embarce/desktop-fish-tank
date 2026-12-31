from __future__ import annotations

import math


GOOGLE_THINKING_LEVELS = ("minimal", "low", "medium", "high", "xhigh")
GOOGLE_IMAGE_SIZES = ("512", "1K", "2K", "4K")
GOOGLE_ASPECT_RATIOS = (
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
    "1:8",
    "8:1",
    "1:4",
    "4:1",
)


def normalize_thinking_level(value: str | None, default: str = "medium") -> str | None:
    cleaned = str(default if value is None else value).strip().lower()
    if cleaned in {"off", "none", "disabled", "false"}:
        return None
    return cleaned if cleaned in GOOGLE_THINKING_LEVELS else default


def normalize_image_size(value: str | None, default: str = "2K") -> str:
    cleaned = str(default if value is None else value).strip().upper()
    return cleaned if cleaned in GOOGLE_IMAGE_SIZES else default


def nearest_aspect_ratio(width: int, height: int) -> str:
    target = max(1.0, float(width)) / max(1.0, float(height))
    return min(
        GOOGLE_ASPECT_RATIOS,
        key=lambda label: abs(math.log((float(label.split(":")[0]) / float(label.split(":")[1])) / target)),
    )


def resolve_aspect_ratio(value: str | None, width: int, height: int) -> str:
    cleaned = str(value or "").strip()
    if cleaned in GOOGLE_ASPECT_RATIOS:
        return cleaned
    return nearest_aspect_ratio(width, height)
