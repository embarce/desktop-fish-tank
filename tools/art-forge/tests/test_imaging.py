from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from art_forge.imaging import cover_crop, process_candidate, remove_background
from art_forge.previews import make_judge_image
from art_forge.qa import validate_strip


def test_key_removal_is_border_flood_not_global_color_delete(magenta_sprite: Image.Image, tmp_path: Path) -> None:
    raw = tmp_path / "raw.png"
    magenta_sprite.save(raw)
    project = __import__("art_forge.project", fromlist=["load_project"]).load_project()
    spec = project.spec("fish-clown")
    processed = process_candidate(raw, spec, project, tmp_path / "out", bg_key="#FF00FF")
    assert processed.strip_path.is_file()
    assert processed.metrics["cutout"]["method"] == "border_flood"
    assert processed.metrics["strip_size"] == [192, 40]
    with Image.open(processed.strip_path) as image:
        arr = np.asarray(image.convert("RGBA"))
        assert arr.shape == (40, 192, 4)
        assert set(np.unique(arr[..., 3]).tolist()) <= {0, 255}
        assert arr[0, 0, 3] == 0 and arr[0, -1, 3] == 0
        colors = np.unique(arr[..., :3][arr[..., 3] == 255].reshape(-1, 3), axis=0)
        assert len(colors) <= spec.max_colors
    report = validate_strip(processed.strip_path, spec, project, processed.metrics)
    assert report["valid"], report["issues"]
    # Tail wave synthesizes distinct up/down phases around the same neutral anchor.
    frames = processed.frames
    assert frames[0].read_bytes() != frames[1].read_bytes()
    neutral = np.asarray(Image.open(frames[2]).convert("RGBA"))
    assert neutral[0, 0, 3] == 0 and neutral[0, -1, 3] == 0


def test_opaque_background_covers_canvas_and_passes_v4_qa(tmp_path: Path) -> None:
    raw = tmp_path / "bg.png"
    image = Image.new("RGB", (1024, 896), "#1784c2")
    draw = ImageDraw.Draw(image)
    for index, color in enumerate(("#083b70", "#0c5b99", "#38b4e5", "#75d7f4", "#ffe9bd", "#5d8fc3", "#3f6fa7", "#f6a1b5")):
        y = index * 110
        draw.rectangle((0, y, 1024, y + 90), fill=color)
    draw.ellipse((90, 560, 930, 850), fill="#f3d39b", outline="#a77a4f", width=12)
    image.save(raw)
    project = __import__("art_forge.project", fromlist=["load_project"]).load_project()
    spec = project.spec("bg-immersive")
    processed = process_candidate(raw, spec, project, tmp_path / "out")
    with Image.open(processed.strip_path) as out:
        assert out.size == (640, 560)
        arr = np.asarray(out.convert("RGBA"))
        assert np.all(arr[..., 3] == 255)
        assert len(np.unique(arr[..., :3].reshape(-1, 3), axis=0)) <= spec.max_colors
    report = validate_strip(processed.strip_path, spec, project, processed.metrics)
    assert report["valid"], report["issues"]


def test_cover_crop_keeps_center_and_target_size() -> None:
    image = Image.new("RGB", (1600, 900), "#ff0000")
    draw = ImageDraw.Draw(image)
    draw.rectangle((700, 300, 900, 600), fill="#00ff00")
    cropped = cover_crop(image, (640, 560))
    assert cropped.size == (640, 560)
    arr = np.asarray(cropped.convert("RGB"))
    assert tuple(arr[280, 320]) == (0, 255, 0)


def test_remove_background_uses_alpha_when_already_transparent() -> None:
    image = Image.new("RGBA", (40, 40), (0, 0, 0, 0))
    ImageDraw.Draw(image).rectangle((10, 10, 30, 30), fill=(255, 0, 0, 255))
    result, meta = remove_background(image, "#FF00FF")
    assert meta["method"] == "alpha"
    assert np.asarray(result)[..., 3].max() == 255


def test_judge_image_is_single_subject_on_magenta_key(tmp_path: Path) -> None:
    project = __import__("art_forge.project", fromlist=["load_project"]).load_project()
    spec = project.spec("fish-clown")
    master = Image.new("RGBA", (spec.width, spec.height), (0, 0, 0, 0))
    ImageDraw.Draw(master).rectangle((14, 9, 48, 30), fill=(255, 120, 40, 255))
    master_path = tmp_path / "master.png"
    master.save(master_path)
    judge_path = make_judge_image(master_path, spec, tmp_path / "judge.png")
    with Image.open(judge_path) as image:
        arr = np.asarray(image.convert("RGB"))
        assert image.size == (640, 400)
        assert tuple(arr[0, 0]) == (255, 0, 255)
        assert tuple(arr[200, 320]) == (255, 120, 40)

