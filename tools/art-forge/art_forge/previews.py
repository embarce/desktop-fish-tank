from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from .models import AssetSpec


LIGHT_BG = (231, 238, 232, 255)
DARK_BG = (19, 34, 43, 255)
PANEL_W = 360
PANEL_H = 300


def _resize_for_panel(image: Image.Image, spec: AssetSpec, panel_size: tuple[int, int]) -> tuple[Image.Image, int]:
    panel_w, panel_h = panel_size
    max_w, max_h = panel_w - 20, panel_h - 20
    if spec.kind in {"background", "layer", "scene"}:
        scale = min(max_w / image.width, max_h / image.height)
        size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
        return image.resize(size, Image.Resampling.LANCZOS), max(1, round(scale))
    nearest = max(1, min(max_w // max(1, image.width), max_h // max(1, image.height)))
    return image.resize((image.width * nearest, image.height * nearest), Image.Resampling.NEAREST), nearest


def make_preview(strip_path: Path, spec: AssetSpec, output_path: Path) -> Path:
    image = Image.open(strip_path).convert("RGBA")
    resized, _ = _resize_for_panel(image, spec, (PANEL_W, PANEL_H))
    canvas = Image.new("RGBA", (PANEL_W * 2, PANEL_H), (0, 0, 0, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, PANEL_W, PANEL_H), fill=LIGHT_BG)
    draw.rectangle((PANEL_W, 0, PANEL_W * 2, PANEL_H), fill=DARK_BG)
    for panel_index in (0, 1):
        x = panel_index * PANEL_W + (PANEL_W - resized.width) // 2
        y = (PANEL_H - resized.height) // 2
        canvas.alpha_composite(resized, (x, y))
    output_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(output_path)
    return output_path


def make_judge_image(master_path: Path, spec: AssetSpec, output_path: Path) -> Path:
    """Create a large, clean, single-subject image for vision-model review.

    Transparent sprites are composited on the required flat magenta key so the
    judge sees one subject and one uniform background, not the dual light/dark
    contact preview used by humans.
    """
    master = Image.open(master_path).convert("RGBA")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if spec.transparent:
        max_dim = max(master.size)
        scale = max(1, min(12, max(1, 640 // max_dim)))
        canvas = Image.new("RGBA", (master.width * scale, master.height * scale), (255, 0, 255, 255))
        enlarged = master.resize(canvas.size, Image.Resampling.NEAREST)
        canvas.alpha_composite(enlarged)
        canvas.convert("RGB").save(output_path)
    elif max(master.size) < 512:
        scale = max(1, 640 // max(master.size))
        master.resize((master.width * scale, master.height * scale), Image.Resampling.NEAREST).convert("RGB").save(output_path)
    else:
        master.convert("RGB").save(output_path)
    return output_path


def make_contact_sheet(job_dir: Path, candidates: list[dict[str, Any]], output_path: Path) -> Path | None:
    usable = [candidate for candidate in candidates if candidate.get("preview")]
    if not usable:
        return None
    cols = 2
    rows = (len(usable) + cols - 1) // cols
    tile_w, tile_h, label_h = 380, 340, 34
    sheet = Image.new("RGBA", (cols * tile_w, rows * tile_h), (8, 24, 32, 255))
    draw = ImageDraw.Draw(sheet)
    for index, candidate in enumerate(usable):
        col, row = index % cols, index // cols
        x0, y0 = col * tile_w, row * tile_h
        preview_path = job_dir / candidate["preview"]
        preview = Image.open(preview_path).convert("RGBA")
        preview.thumbnail((tile_w - 12, tile_h - label_h - 10), Image.Resampling.NEAREST)
        px = x0 + (tile_w - preview.width) // 2
        py = y0 + 4 + (tile_h - label_h - 8 - preview.height) // 2
        sheet.alpha_composite(preview, (px, py))
        draw.rectangle((x0, y0 + tile_h - label_h, x0 + tile_w - 1, y0 + tile_h - 1), fill=(6, 24, 34, 255))
        label = (
            f"{candidate['id']}  {'VALID' if candidate.get('valid') else 'REJECT'}  "
            f"score {float(candidate.get('score', 0)):.1f}"
        )
        draw.text((x0 + 10, y0 + tile_h - label_h + 10), label, fill=(224, 242, 232, 255))
    output_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(output_path)
    return output_path

