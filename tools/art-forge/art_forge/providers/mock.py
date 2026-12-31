from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

from ..models import GenerationResult
from ..tracing import JobTracer
from .base import ImageProvider


DEFAULT_PALETTE = [
    "#75d7f4", "#38b4e5", "#1784c2", "#0c5b99", "#083b70",
    "#ffe9bd", "#f3d39b", "#d3aa72", "#5d8fc3", "#3f6fa7", "#294d80",
    "#bfe4d4", "#86b7a4", "#508371", "#ffd968", "#f1b53a", "#d98520",
    "#f6a1b5", "#df728d", "#b98bd8", "#84c95c", "#4e9450",
    "#f36b20", "#ffd1da", "#fff3dd", "#2f89f0", "#ffe557", "#3b241a",
]


def _rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return (int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16))


class MockProvider(ImageProvider):
    """Offline deterministic provider for dry-runs, tests and UI development.

    It intentionally produces explicit placeholder art rather than pretending to be
    AI art. Metadata records method=mock so installed previews remain traceable.
    """

    name = "mock"
    default_model = "mock-shape-v1"

    def __init__(self, palette: list[str] | None = None) -> None:
        self.palette = [_rgb(value) for value in (palette or DEFAULT_PALETTE)]

    def _color(self, index: int) -> tuple[int, int, int]:
        return self.palette[index % len(self.palette)]

    def _draw_background(self, image: Image.Image, rng: random.Random) -> None:
        draw = ImageDraw.Draw(image)
        w, h = image.size
        bands = [self._color(0), self._color(1), self._color(2), self._color(3), self._color(4)]
        for i, color in enumerate(bands):
            y0 = int(h * i / len(bands))
            y1 = int(h * (i + 1) / len(bands))
            draw.rectangle((0, y0, w, y1), fill=color)
        # Hard-edged, stepped light shafts.
        for x_ratio, width_ratio in ((0.16, 0.11), (0.44, 0.08), (0.72, 0.13)):
            x0 = int(w * (x_ratio + rng.uniform(-0.02, 0.02)))
            top_w = int(w * width_ratio)
            bottom_x = x0 + int(w * 0.19)
            bottom_w = int(top_w * 1.8)
            draw.polygon([(x0, 0), (x0 + top_w, 0), (bottom_x + bottom_w, int(h * 0.72)), (bottom_x, int(h * 0.72))], fill=self._color(10))
        # Far cliffs: chunky low-contrast shapes framing the centre.
        for side in (0, 1):
            points = []
            steps = 7
            for i in range(steps + 1):
                x = int(w * (i / steps) * 0.27)
                if side == 1:
                    x = w - x
                top = int(h * (0.25 + 0.07 * math.sin(i * 1.7 + side) + i * 0.035))
                points.append((x, top))
            points.extend([(w if side == 1 else 0, int(h * 0.9)), (w if side == 1 else 0, int(h * 0.3))] if side == 1 else [(0, int(h * 0.9)), (0, int(h * 0.3))])
            draw.polygon(points, fill=self._color(7))
        # Mid rock terraces.
        for side in (0, 1):
            for i in range(3):
                bw, bh = int(w * (0.24 - i * 0.04)), int(h * 0.13)
                x0 = int(w * (0.02 + i * 0.08)) if side == 0 else int(w * (0.98 - 0.13 - i * 0.08 - (0.24 - i * 0.04)))
                y0 = int(h * (0.62 + i * 0.07))
                draw.rectangle((x0, y0, x0 + bw, y0 + bh), fill=self._color(8))
                draw.rectangle((x0, y0, x0 + bw, y0 + max(3, bh // 6)), fill=self._color(10))
        # Warm sand island and coral silhouettes as the foreground anchor.
        draw.ellipse((int(w * 0.12), int(h * 0.77), int(w * 0.88), int(h * 0.96)), fill=self._color(6))
        for cx, col, height in ((0.24, 17, 0.19), (0.73, 18, 0.23), (0.82, 19, 0.12)):
            x = int(w * cx)
            base = int(h * 0.86)
            top = base - int(h * height)
            draw.line((x, base, x, top), fill=self._color(col), width=max(5, w // 95))
            draw.line((x, top + 18, x - 22, top + 44), fill=self._color(col), width=max(4, w // 120))
            draw.line((x, top + 30, x + 24, top + 56), fill=self._color(col), width=max(4, w // 120))

    def _draw_sprite(self, image: Image.Image, asset_id: str, rng: random.Random) -> None:
        draw = ImageDraw.Draw(image)
        w, h = image.size
        cx, cy = w // 2, h // 2
        dark = self._color(27)
        unit = min(w, h)
        # Keep placeholder silhouettes away from the generation canvas edge so
        # keying/fit tests exercise the real framing contract.
        shift = rng.randint(-unit // 60, unit // 60)
        cx += shift

        if asset_id == "reef-base":
            # Foreground-only placeholder: warm sand, chunky blue rocks, coral and cave.
            draw.ellipse((int(w * 0.10), int(h * 0.64), int(w * 0.90), int(h * 0.91)), fill=self._color(6), outline=self._color(27), width=max(4, unit // 90))
            draw.rectangle((int(w * 0.18), int(h * 0.48), int(w * 0.40), int(h * 0.74)), fill=self._color(8), outline=dark, width=max(4, unit // 90))
            draw.rectangle((int(w * 0.33), int(h * 0.56), int(w * 0.62), int(h * 0.75)), fill=self._color(11), outline=dark, width=max(4, unit // 90))
            draw.ellipse((int(w * 0.43), int(h * 0.60), int(w * 0.53), int(h * 0.76)), fill=self._color(4), outline=dark, width=max(4, unit // 90))
            for x_ratio, color_index in ((0.22, 17), (0.76, 18)):
                x = int(w * x_ratio)
                base = int(h * 0.69)
                top = int(h * 0.43)
                draw.line((x, base, x, top), fill=self._color(color_index), width=max(8, unit // 55))
                draw.line((x, top + 80, x - unit * 0.07, top + 125), fill=self._color(color_index), width=max(6, unit // 75))
                draw.line((x, top + 110, x + unit * 0.07, top + 155), fill=self._color(color_index), width=max(6, unit // 75))
        elif asset_id in {"bg-cliffs-far", "bg-ruins-mid"}:
            # Transparent scene layer placeholder: side framing only, central keyed gap.
            for side in (0, 1):
                for tier in range(3):
                    bw = int(w * (0.25 - tier * 0.035))
                    bh = int(h * 0.24)
                    x0 = int(w * (0.02 + tier * 0.055)) if side == 0 else int(w * (0.98 - 0.055 - tier * 0.055 - (0.25 - tier * 0.035)))
                    y0 = int(h * (0.39 + tier * 0.14))
                    color = self._color(7 if asset_id == "bg-cliffs-far" else 8 + tier)
                    draw.rectangle((x0, y0, x0 + bw, y0 + bh), fill=color, outline=dark, width=max(3, unit // 150))
                    draw.rectangle((x0, y0, x0 + bw, y0 + max(5, bh // 7)), fill=self._color(10 if asset_id == "bg-cliffs-far" else 13))
            if asset_id == "bg-ruins-mid":
                draw.rounded_rectangle((int(w * 0.37), int(h * 0.69), int(w * 0.63), int(h * 0.88)), radius=10, fill=self._color(13), outline=dark, width=max(3, unit // 150))
                draw.ellipse((int(w * 0.45), int(h * 0.73), int(w * 0.55), int(h * 0.89)), fill=self._color(4), outline=dark, width=max(3, unit // 180))
        elif asset_id.startswith("pillar"):
            shaft_w = unit // 4
            top, bottom = int(h * 0.08), int(h * 0.92)
            draw.rectangle((cx - shaft_w // 2, top + 45, cx + shaft_w // 2, bottom - 40), fill=self._color(11), outline=dark, width=max(3, unit // 85))
            draw.rectangle((cx - shaft_w // 2 - 25, top, cx + shaft_w // 2 + 25, top + 42), fill=self._color(11), outline=dark, width=max(3, unit // 85))
            draw.rectangle((cx - shaft_w // 2 - 30, bottom - 55, cx + shaft_w // 2 + 30, bottom), fill=self._color(12), outline=dark, width=max(3, unit // 85))
            for i in range(5):
                y = top + 100 + i * int((bottom - top - 180) / 5)
                draw.rectangle((cx - shaft_w // 2 - 6, y, cx + shaft_w // 2 + 6, y + 12), fill=self._color(15))
        elif asset_id == "clam":
            draw.ellipse((cx - unit * 0.36, cy - unit * 0.02, cx + unit * 0.36, cy + unit * 0.38), fill=self._color(19), outline=dark, width=max(4, unit // 70))
            draw.ellipse((cx - unit * 0.31, cy - unit * 0.27, cx + unit * 0.31, cy + unit * 0.16), fill=self._color(17), outline=dark, width=max(4, unit // 70))
            draw.ellipse((cx - unit * 0.08, cy + unit * 0.01, cx + unit * 0.08, cy + unit * 0.17), fill=self._color(24))
        elif asset_id == "dragon-gate":
            draw.polygon([(cx - w * 0.36, cy - h * 0.03), (cx, cy - h * 0.36), (cx + w * 0.36, cy - h * 0.03)], fill=self._color(13), outline=dark)
            for dx in (-w * 0.23, w * 0.23):
                draw.rectangle((cx + dx - 14, cy - h * 0.06, cx + dx + 14, cy + h * 0.35), fill=self._color(11), outline=dark, width=3)
            draw.rectangle((cx - w * 0.28, cy - h * 0.02, cx + w * 0.28, cy + h * 0.08), fill=self._color(14), outline=dark, width=3)
        elif asset_id == "seahorse":
            for i in range(7):
                x = cx + int(math.sin(i * 1.1) * unit * 0.08)
                y = int(h * 0.24 + i * h * 0.085)
                draw.ellipse((x - unit * 0.08, y - unit * 0.08, x + unit * 0.08, y + unit * 0.08), fill=self._color(22), outline=dark)
            draw.ellipse((cx - unit * 0.09, cy - unit * 0.2, cx + unit * 0.09, cy - unit * 0.05), fill=self._color(24), outline=dark)
            draw.ellipse((cx + unit * 0.01, cy - unit * 0.15, cx + unit * 0.09, cy - unit * 0.08), fill=dark)
        elif asset_id == "dragon":
            points = []
            for i in range(13):
                t = i / 12
                x = int(w * (0.12 + 0.67 * t))
                y = int(h * (0.52 + 0.15 * math.sin(t * math.pi * 2.2)))
                points.append((x, y))
            draw.line(points, fill=self._color(14), width=max(12, unit // 22), joint="curve")
            for i, point in enumerate(points):
                r = int(unit * (0.055 - 0.025 * i / 12))
                draw.ellipse((point[0] - r, point[1] - r, point[0] + r, point[1] + r), fill=self._color(14), outline=dark)
            hx, hy = points[-1]
            draw.ellipse((hx - 34, hy - 30, hx + 55, hy + 30), fill=self._color(15), outline=dark, width=4)
            draw.polygon([(hx + 5, hy - 20), (hx + 20, hy - 65), (hx + 30, hy - 15)], fill=self._color(13), outline=dark)
            draw.ellipse((hx + 18, hy - 8, hx + 29, hy + 3), fill=dark)
        elif asset_id.startswith("swimmer"):
            draw.ellipse((cx - unit * 0.11, cy - unit * 0.26, cx + unit * 0.11, cy - unit * 0.03), fill=self._color(24), outline=dark, width=max(3, unit // 100))
            draw.ellipse((cx - unit * 0.13, cy - unit * 0.31, cx + unit * 0.13, cy - unit * 0.15), fill=self._color(25 if "blue" in asset_id else 26), outline=dark, width=max(3, unit // 100))
            draw.rounded_rectangle((cx - unit * 0.15, cy - unit * 0.08, cx + unit * 0.13, cy + unit * 0.27), radius=unit // 18, fill=self._color(0 if "blue" in asset_id else 26), outline=dark, width=max(3, unit // 100))
            draw.line((cx - unit * 0.09, cy + unit * 0.12, cx - unit * 0.25, cy + unit * 0.21), fill=self._color(24), width=max(5, unit // 70))
            draw.line((cx + unit * 0.06, cy + unit * 0.12, cx + unit * 0.22, cy + unit * 0.03), fill=self._color(24), width=max(5, unit // 70))
            draw.ellipse((cx + unit * 0.04, cy - unit * 0.17, cx + unit * 0.085, cy - unit * 0.12), fill=dark)
        elif asset_id.startswith("turtle"):
            draw.ellipse((cx - unit * 0.28, cy - unit * 0.22, cx + unit * 0.20, cy + unit * 0.22), fill=self._color(12 if "green" in asset_id else 15), outline=dark, width=max(4, unit // 80))
            draw.ellipse((cx + unit * 0.14, cy - unit * 0.12, cx + unit * 0.36, cy + unit * 0.08), fill=self._color(11), outline=dark)
            draw.polygon([(cx - unit * 0.05, cy - unit * 0.2), (cx - unit * 0.28, cy - unit * 0.36), (cx - unit * 0.19, cy - unit * 0.15)], fill=self._color(12), outline=dark)
            draw.polygon([(cx + unit * 0.02, cy - unit * 0.17), (cx + unit * 0.20, cy - unit * 0.33), (cx + unit * 0.19, cy - unit * 0.12)], fill=self._color(12), outline=dark)
        elif asset_id.startswith("octo"):
            draws = {"coral": 17, "violet": 19, "jade": 11}
            color_index = next((value for key, value in draws.items() if key in asset_id), 17)
            draw.ellipse((cx - unit * 0.25, cy - unit * 0.27, cx + unit * 0.25, cy + unit * 0.10), fill=self._color(color_index), outline=dark, width=max(4, unit // 75))
            for i, dx in enumerate((-0.22, -0.08, 0.08, 0.22)):
                x0 = cx + int(unit * dx)
                draw.arc((x0 - 22, cy + 5, x0 + 22, cy + 62 + i * 4), 15, 165, fill=self._color(color_index), width=max(9, unit // 26))
                draw.arc((x0 - 22, cy + 5, x0 + 22, cy + 62 + i * 4), 15, 165, fill=dark, width=2)
            draw.ellipse((cx + unit * 0.03, cy - unit * 0.14, cx + unit * 0.10, cy - unit * 0.07), fill=dark)
        elif asset_id == "food-pellet":
            draw.ellipse((cx - unit * 0.32, cy - unit * 0.25, cx + unit * 0.32, cy + unit * 0.25), fill=self._color(15), outline=dark, width=max(3, unit // 45))
            draw.rectangle((cx - unit * 0.15, cy - unit * 0.12, cx, cy + unit * 0.02), fill=self._color(14))
        else:
            # Fish / koi / angel / puffer: a readable round body + tail + eye.
            main_idx = 22 if asset_id in {"fish-clown", "fish-koi"} else 25
            if asset_id in {"fish-tangblue", "fish-koi-fry"}:
                main_idx = 25
            elif asset_id in {"fish-tangyellow", "fish-puffer"}:
                main_idx = 26
            elif asset_id in {"fish-angel", "fish-koi-gold"}:
                main_idx = 16 if "gold" in asset_id else 0
            draw.polygon([(cx - unit * 0.25, cy), (cx - unit * 0.48, cy - unit * 0.23), (cx - unit * 0.42, cy), (cx - unit * 0.48, cy + unit * 0.23)], fill=self._color(14), outline=dark)
            draw.ellipse((cx - unit * 0.32, cy - unit * 0.29, cx + unit * 0.33, cy + unit * 0.29), fill=self._color(main_idx), outline=dark, width=max(4, unit // 75))
            draw.polygon([(cx - unit * 0.07, cy - unit * 0.25), (cx + unit * 0.08, cy - unit * 0.43), (cx + unit * 0.20, cy - unit * 0.23)], fill=self._color(main_idx), outline=dark)
            if asset_id in {"fish-clown", "fish-koi", "fish-koi-fry"}:
                for dx in (-0.12, 0.13):
                    x0 = cx + int(unit * dx)
                    draw.rectangle((x0 - 12, cy - unit * 0.23, x0 + 12, cy + unit * 0.23), fill=self._color(24), outline=dark, width=3)
            draw.ellipse((cx + unit * 0.15, cy - unit * 0.12, cx + unit * 0.25, cy - unit * 0.02), fill=self._color(24), outline=dark)
            draw.ellipse((cx + unit * 0.19, cy - unit * 0.09, cx + unit * 0.225, cy - unit * 0.055), fill=dark)

    def generate(
        self,
        *,
        prompt: str,
        negative_prompt: str,
        width: int,
        height: int,
        seed: int,
        output_path: Path,
        asset_id: str,
        role: str,
        bg_key: str | None = None,
        tracer: JobTracer | None = None,
    ) -> GenerationResult:
        rng = random.Random(seed)
        image = Image.new("RGB", (width, height), bg_key or "#75d7f4")
        if bg_key is None:
            self._draw_background(image, rng)
        else:
            self._draw_sprite(image, asset_id, rng)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        image.save(output_path)
        if tracer:
            tracer.record(
                "image.generate",
                "生成离线 Mock 占位母图",
                request={"provider": self.name, "model": self.default_model, "size": [width, height], "seed": seed, "asset_id": asset_id, "bg_key": bg_key},
                response={"path": str(output_path), "placeholder": True},
                meta={"provider": self.name, "model": self.default_model},
            )
        return GenerationResult(
            path=output_path,
            provider=self.name,
            model=self.default_model,
            seed=seed,
            request_id=f"mock-{seed}",
            metadata={"placeholder": True, "note": "Mock output only; not an AI-generated final asset."},
        )

