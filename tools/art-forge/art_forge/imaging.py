from __future__ import annotations

import math
import os
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

from .models import AssetSpec, ProjectConfig


@dataclass
class ProcessedResult:
    master_path: Path
    strip_path: Path
    frames: list[Path]
    metrics: dict[str, Any]


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    value = value.strip().lstrip("#")
    if len(value) != 6:
        raise ValueError(f"颜色必须是 6 位十六进制: {value}")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


def palette_array(colors: list[str]) -> np.ndarray:
    return np.array([hex_to_rgb(color) for color in colors], dtype=np.float32)


def _nearest_palette_indices(rgb: np.ndarray, palette: np.ndarray, chunk_size: int = 8192) -> np.ndarray:
    flat = rgb.reshape(-1, 3).astype(np.float32)
    result = np.empty(flat.shape[0], dtype=np.int32)
    palette_f = palette.astype(np.float32)
    for start in range(0, flat.shape[0], chunk_size):
        chunk = flat[start : start + chunk_size]
        # Weighted RGB distance approximates perceptual separation while keeping the pipeline tiny and deterministic.
        delta = chunk[:, None, :] - palette_f[None, :, :]
        distance = delta[..., 0] ** 2 * 0.30 + delta[..., 1] ** 2 * 0.59 + delta[..., 2] ** 2 * 0.11
        result[start : start + len(chunk)] = np.argmin(distance, axis=1)
    return result.reshape(rgb.shape[:2])


def quantize_rgba(image: Image.Image, palette: np.ndarray, max_colors: int) -> tuple[Image.Image, dict[str, Any]]:
    arr = np.asarray(image.convert("RGBA"), dtype=np.uint8).copy()
    alpha_mask = arr[..., 3] >= 128
    arr[..., 3] = np.where(alpha_mask, 255, 0).astype(np.uint8)
    rgb = arr[..., :3]
    opaque_positions = np.argwhere(alpha_mask)
    before_colors = len(np.unique(rgb[alpha_mask].reshape(-1, 3), axis=0)) if np.any(alpha_mask) else 0
    if not np.any(alpha_mask):
        return Image.fromarray(arr, "RGBA"), {"before_colors": 0, "after_colors": 0}

    # First map to the full project palette, then keep only the most frequent colors for this asset.
    full_indices = _nearest_palette_indices(rgb, palette)
    mapped = palette[full_indices[alpha_mask]].astype(np.uint8)
    unique, counts = np.unique(mapped, axis=0, return_counts=True)
    order = np.argsort(-counts)
    selected = unique[order[: max(1, max_colors)]]
    selected_indices = _nearest_palette_indices(rgb, selected.astype(np.float32))
    final_rgb = selected[selected_indices].astype(np.uint8)
    rgb[alpha_mask] = final_rgb[alpha_mask]
    arr[..., :3] = rgb
    after_colors = len(np.unique(rgb[alpha_mask].reshape(-1, 3), axis=0))
    return Image.fromarray(arr, "RGBA"), {"before_colors": before_colors, "after_colors": after_colors}


def _binary_alpha(image: Image.Image) -> Image.Image:
    arr = np.asarray(image.convert("RGBA"), dtype=np.uint8).copy()
    arr[..., 3] = np.where(arr[..., 3] >= 128, 255, 0).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def _remove_key_fallback(image: Image.Image, key_hex: str | None, tolerance: int = 58) -> tuple[Image.Image, dict[str, Any]]:
    work = image.convert("RGBA")
    if work.getextrema()[3][0] < 250:
        return work, {"method": "alpha", "tolerance": 0}

    # Work at a bounded size so border flood-fill stays fast on 1024+ masters.
    max_side = max(work.size)
    scale = min(1.0, 640.0 / max_side)
    if scale < 1.0:
        work = work.resize((max(1, round(work.width * scale)), max(1, round(work.height * scale))), Image.Resampling.LANCZOS)
    rgb = np.asarray(work.convert("RGB"), dtype=np.int16)
    h, w = rgb.shape[:2]
    border = np.concatenate([rgb[0, :, :], rgb[-1, :, :], rgb[:, 0, :], rgb[:, -1, :]], axis=0)
    median = np.median(border, axis=0)
    if key_hex:
        key = np.array(hex_to_rgb(key_hex), dtype=np.float32)
        # Use the key when the generated background stayed close to it; otherwise trust the real border colour.
        median = key if np.linalg.norm(median - key) < 55 else median
    delta = rgb.astype(np.float32) - median.astype(np.float32)
    distance = np.sqrt(delta[..., 0] ** 2 + delta[..., 1] ** 2 + delta[..., 2] ** 2)
    border_distance = np.sqrt(((border.astype(np.float32) - median.astype(np.float32)) ** 2).sum(axis=1))
    tol = float(np.clip(max(tolerance, np.percentile(border_distance, 95) + 12), tolerance, 125))
    candidate = distance <= tol

    bg_mask = np.zeros((h, w), dtype=bool)
    queue: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if candidate[y, x] and not bg_mask[y, x]:
                bg_mask[y, x] = True
                queue.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if candidate[y, x] and not bg_mask[y, x]:
                bg_mask[y, x] = True
                queue.append((y, x))
    while queue:
        y, x = queue.popleft()
        if y > 0 and candidate[y - 1, x] and not bg_mask[y - 1, x]:
            bg_mask[y - 1, x] = True
            queue.append((y - 1, x))
        if y + 1 < h and candidate[y + 1, x] and not bg_mask[y + 1, x]:
            bg_mask[y + 1, x] = True
            queue.append((y + 1, x))
        if x > 0 and candidate[y, x - 1] and not bg_mask[y, x - 1]:
            bg_mask[y, x - 1] = True
            queue.append((y, x - 1))
        if x + 1 < w and candidate[y, x + 1] and not bg_mask[y, x + 1]:
            bg_mask[y, x + 1] = True
            queue.append((y, x + 1))

    arr = np.asarray(work, dtype=np.uint8).copy()
    arr[..., 3] = np.where(bg_mask, 0, 255).astype(np.uint8)
    # Erode high-resolution matte by one source pixel to strip chroma-key fringe.
    alpha = Image.fromarray(arr[..., 3], "L").filter(ImageFilter.MinFilter(3))
    arr[..., 3] = np.asarray(alpha, dtype=np.uint8)
    result = Image.fromarray(arr, "RGBA")
    return result, {
        "method": "border_flood",
        "background_rgb": [round(float(v), 1) for v in median],
        "border_std": round(float(np.std(border_distance)), 2),
        "tolerance": round(tol, 1),
        "background_fraction": round(float(bg_mask.mean()), 4),
    }


def remove_background(image: Image.Image, key_hex: str | None, use_rembg: bool = False) -> tuple[Image.Image, dict[str, Any]]:
    if use_rembg or os.environ.get("ART_FORGE_USE_REMBG", "0") == "1":
        try:
            from rembg import remove  # type: ignore

            cutout = remove(image.convert("RGBA"))
            return _binary_alpha(cutout), {"method": "rembg"}
        except Exception as exc:  # noqa: BLE001 - optional dependency; deterministic fallback remains
            result, meta = _remove_key_fallback(image, key_hex)
            meta["rembg_fallback"] = f"{type(exc).__name__}: {exc}"
            return result, meta
    return _remove_key_fallback(image, key_hex)


def cover_crop(image: Image.Image, size: tuple[int, int]) -> Image.Image:
    src = image.convert("RGBA")
    tw, th = size
    sw, sh = src.size
    src_ratio = sw / sh
    target_ratio = tw / th
    if src_ratio > target_ratio:
        crop_w = round(sh * target_ratio)
        left = (sw - crop_w) // 2
        src = src.crop((left, 0, left + crop_w, sh))
    elif src_ratio < target_ratio:
        crop_h = round(sw / target_ratio)
        top = (sh - crop_h) // 2
        src = src.crop((0, top, sw, top + crop_h))
    return src.resize((tw, th), Image.Resampling.LANCZOS)


def fit_subject(image: Image.Image, spec: AssetSpec) -> tuple[Image.Image, dict[str, Any]]:
    rgba = image.convert("RGBA")
    alpha = np.asarray(rgba)[..., 3]
    ys, xs = np.where(alpha >= 128)
    if not len(xs):
        raise ValueError(f"{spec.id}: 抠图后没有主体像素")
    bbox = (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1)
    touches_edge = bbox[0] <= 1 or bbox[1] <= 1 or bbox[2] >= rgba.width - 1 or bbox[3] >= rgba.height - 1
    crop = rgba.crop(bbox)
    margin = max(0, spec.margin)
    inner_w = max(1, spec.width - 2 * margin)
    inner_h = max(1, spec.height - 2 * margin)
    scale = min(inner_w / crop.width, inner_h / crop.height)
    new_w = max(1, min(inner_w, round(crop.width * scale)))
    new_h = max(1, min(inner_h, round(crop.height * scale)))
    resized = crop.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", spec.cell, (0, 0, 0, 0))
    x = (spec.width - new_w) // 2
    if spec.alignment == "bottom":
        y = spec.height - margin - new_h
    elif spec.alignment == "top":
        y = margin
    else:
        y = (spec.height - new_h) // 2
    canvas.alpha_composite(resized, (max(0, x), max(0, y)))
    return _binary_alpha(canvas), {
        "source_bbox": bbox,
        "source_touch_edge": touches_edge,
        "scaled_size": [new_w, new_h],
        "placement": [max(0, x), max(0, y)],
    }


def _clean_small_components(image: Image.Image, min_area: int = 2) -> tuple[Image.Image, dict[str, Any]]:
    arr = np.asarray(image.convert("RGBA"), dtype=np.uint8).copy()
    mask = arr[..., 3] >= 128
    h, w = mask.shape
    visited = np.zeros((h, w), dtype=bool)
    sizes: list[int] = []
    largest = 0
    opaque_total = int(mask.sum())
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or visited[y, x]:
                continue
            visited[y, x] = True
            queue: deque[tuple[int, int]] = deque([(y, x)])
            pixels: list[tuple[int, int]] = []
            while queue:
                cy, cx = queue.popleft()
                pixels.append((cy, cx))
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        queue.append((ny, nx))
            sizes.append(len(pixels))
            largest = max(largest, len(pixels))
            keep = len(pixels) >= min_area and len(pixels) >= max(min_area, opaque_total * 0.001)
            if not keep:
                for cy, cx in pixels:
                    arr[cy, cx, 3] = 0
    return Image.fromarray(arr, "RGBA"), {
        "component_count": len(sizes),
        "component_sizes": sorted(sizes, reverse=True)[:8],
        "largest_component_share": round(largest / max(1, opaque_total), 4),
    }


def _shift_columns(image: Image.Image, amplitude: int, center_x: float, min_x: int, max_shift: int) -> Image.Image:
    if amplitude == 0:
        return image.copy()
    arr = np.asarray(image.convert("RGBA"), dtype=np.uint8)
    out = np.zeros_like(arr)
    h, w = arr.shape[:2]
    half_span = max(1.0, center_x - min_x)
    for x in range(w):
        weight = max(0.0, min(1.0, (center_x - x) / half_span))
        shift = int(round(amplitude * max_shift * (weight**1.2)))
        if shift == 0:
            out[:, x, :] = arr[:, x, :]
            continue
        if shift > 0:
            out[shift:h, x, :] = arr[0 : h - shift, x, :]
        else:
            out[0 : h + shift, x, :] = arr[-shift:h, x, :]
    return Image.fromarray(out, "RGBA")


def _shift_image(image: Image.Image, dy: int) -> Image.Image:
    if dy == 0:
        return image.copy()
    arr = np.asarray(image.convert("RGBA"), dtype=np.uint8)
    out = np.zeros_like(arr)
    if dy > 0:
        out[dy:, :, :] = arr[:-dy, :, :]
    else:
        out[:dy, :, :] = arr[-dy:, :, :]
    return Image.fromarray(out, "RGBA")


def synthesize_frames(master: Image.Image, spec: AssetSpec) -> list[Image.Image]:
    if spec.frames <= 1 or spec.animation == "none":
        return [master.copy() for _ in range(spec.frames)]
    if spec.frames == 2:
        phases = [-1.0, 1.0]
    elif spec.frames == 3:
        # Matches the existing game semantics: frame 0 up/left phase, frame 1 down/right phase, frame 2 neutral.
        phases = [-1.0, 1.0, 0.0]
    else:
        phases = [math.sin((i / spec.frames) * math.tau) for i in range(spec.frames)]

    arr = np.asarray(master.convert("RGBA"))
    ys, xs = np.where(arr[..., 3] >= 128)
    if len(xs):
        center_x = float((int(xs.min()) + int(xs.max())) / 2)
        min_x = int(xs.min())
    else:
        center_x, min_x = spec.width / 2, 0

    if spec.animation == "tail_wave":
        max_shift = min(3, max(1, round(spec.width / 36)))
        frames = [_shift_columns(master, int(round(phase)), center_x, min_x, max_shift) for phase in phases]
    else:
        frames = [_shift_image(master, int(round(phase))) for phase in phases]
    return [_binary_alpha(frame) for frame in frames]


def make_strip(frames: list[Image.Image]) -> Image.Image:
    if not frames:
        raise ValueError("没有可拼帧的图片")
    w, h = frames[0].size
    strip = Image.new("RGBA", (w * len(frames), h), (0, 0, 0, 0))
    for index, frame in enumerate(frames):
        if frame.size != (w, h):
            raise ValueError(f"第 {index} 帧尺寸不一致")
        strip.alpha_composite(frame, (index * w, 0))
    return strip


def process_candidate(
    raw_path: Path,
    spec: AssetSpec,
    project: ProjectConfig,
    output_dir: Path,
    *,
    bg_key: str | None = "#FF00FF",
    use_rembg: bool = False,
) -> ProcessedResult:
    output_dir.mkdir(parents=True, exist_ok=True)
    source = Image.open(raw_path).convert("RGBA")
    source_size = list(source.size)
    palette = palette_array(project.palette_colors)
    metadata: dict[str, Any] = {"source_size": source_size, "asset": spec.id}

    if not spec.transparent:
        normalized = cover_crop(source, spec.cell)
        metadata["processing"] = "cover_canvas"
        metadata["cutout"] = {"method": "opaque"}
    else:
        keyed, cutout_meta = remove_background(source, bg_key, use_rembg=use_rembg)
        metadata["cutout"] = cutout_meta
        if spec.processing == "canvas_layer":
            normalized = keyed.resize(spec.cell, Image.Resampling.LANCZOS)
            normalized = _binary_alpha(normalized)
            metadata["processing"] = "canvas_layer"
        elif spec.processing == "fit_subject":
            normalized, placement = fit_subject(keyed, spec)
            metadata.update(placement)
            metadata["processing"] = "fit_subject"
        else:
            raise ValueError(f"{spec.id}: 未知 processing={spec.processing}")

    normalized = _binary_alpha(normalized)
    if spec.transparent:
        normalized, component_meta = _clean_small_components(normalized, min_area=2)
        metadata.update(component_meta)
    normalized, palette_meta = quantize_rgba(normalized, palette, spec.max_colors)
    normalized = _binary_alpha(normalized)
    metadata["palette"] = palette_meta

    frames = synthesize_frames(normalized, spec)
    strip = make_strip(frames)
    master_path = output_dir / "master.png"
    strip_path = output_dir / "strip.webp"
    normalized.save(master_path)
    strip.save(strip_path, format="WEBP", lossless=True, quality=100, method=6)
    frame_paths: list[Path] = []
    for index, frame in enumerate(frames):
        frame_path = output_dir / f"frame-{index}.png"
        frame.save(frame_path)
        frame_paths.append(frame_path)
    metadata["strip_size"] = list(strip.size)
    metadata["strip_bytes"] = strip_path.stat().st_size
    return ProcessedResult(master_path=master_path, strip_path=strip_path, frames=frame_paths, metrics=metadata)

