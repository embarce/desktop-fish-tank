from __future__ import annotations

from pathlib import Path

import pytest
from PIL import Image, ImageDraw


@pytest.fixture
def magenta_sprite() -> Image.Image:
    image = Image.new("RGBA", (900, 600), (255, 0, 255, 255))
    draw = ImageDraw.Draw(image)
    # A deliberately chunky high-resolution master with a readable eye and tail.
    draw.ellipse((210, 150, 650, 470), fill=(255, 143, 60, 255), outline=(59, 36, 26, 255), width=12)
    draw.rectangle((160, 210, 300, 280), fill=(255, 229, 87, 255))
    draw.rectangle((350, 160, 395, 460), fill=(255, 243, 221, 255))
    draw.ellipse((535, 235, 620, 320), fill=(255, 243, 221, 255), outline=(59, 36, 26, 255), width=8)
    draw.ellipse((570, 265, 610, 305), fill=(59, 36, 26, 255))
    return image


@pytest.fixture
def tmp_project(tmp_path: Path):
    from dataclasses import replace
    from art_forge.project import load_project

    return replace(
        load_project(),
        staging_dir=tmp_path / "staging",
        build_dir=tmp_path / "build",
        default_target=tmp_path / "installed",
    )

