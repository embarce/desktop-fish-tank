from __future__ import annotations

import shutil
import os
from dataclasses import replace
from pathlib import Path

import pytest

from art_forge.project import (
    asset_output_relpath,
    build_custom_asset,
    category_id_for_spec,
    generation_size,
    load_project,
    save_user_asset,
)


def test_project_has_lantern_tide_v4_specs() -> None:
    project = load_project()
    assert project.manifest_pack == "studio.lanterntide.pixel-v4"
    builtin_count = len(project.specs) - len(project.custom_asset_ids)
    assert builtin_count == 28
    assert len(project.palette_colors) >= 90
    assert project.grid == {"scene_unit": [320, 280], "master_art": [640, 560], "compact_art": [320, 280]}

    clown = project.spec("fish-clown")
    assert (clown.width, clown.height) == (64, 40)
    assert clown.frames == 3
    assert clown.max_colors == 24
    assert clown.transparent and clown.animation == "tail_wave"

    dragon = project.spec("dragon")
    assert (dragon.width, dragon.height) == (236, 76)

    reef = project.spec("reef-base")
    assert (reef.width, reef.height) == (640, 560)
    assert reef.kind == "scene" and reef.transparent

    background = project.spec("bg-immersive")
    assert (background.width, background.height) == (640, 560)
    assert not background.transparent
    assert background.processing == "cover_canvas"


def test_output_paths_and_generation_sizes_follow_asset_geometry() -> None:
    project = load_project()
    assert asset_output_relpath(project.spec("fish-clown")) == "assets/art/fish/fish-clown.webp"
    assert asset_output_relpath(project.spec("bg-cliffs-far")) == "assets/art/background/bg-cliffs-far.webp"
    assert generation_size(project.spec("fish-clown")) == (1024, 1024)
    assert generation_size(project.spec("pillar-west")) == (768, 1344)
    assert generation_size(project.spec("bg-immersive")) == (1024, 896)


def test_env_local_is_preferred_over_env(tmp_path: Path, monkeypatch) -> None:
    source = Path(__file__).resolve().parents[1]
    shutil.copytree(source / "configs", tmp_path / "configs")
    (tmp_path / ".env").write_text("MOARK_LLM_MODEL=from-env\n", encoding="utf-8")
    (tmp_path / ".env.local").write_text("MOARK_LLM_MODEL=from-local\n", encoding="utf-8")
    monkeypatch.delenv("MOARK_LLM_MODEL", raising=False)
    load_project(tmp_path)
    assert os.environ["MOARK_LLM_MODEL"] == "from-local"


def test_categories_and_custom_asset_roundtrip(tmp_path: Path) -> None:
    source = Path(__file__).resolve().parents[1]
    shutil.copytree(source / "configs", tmp_path / "configs")
    project = load_project(tmp_path)
    assert {"fish", "life", "scenery", "food", "background", "background_layer"} <= set(project.categories)
    assert category_id_for_spec(project, project.spec("fish-clown")) == "fish"
    assert category_id_for_spec(project, project.spec("bg-cliffs-far")) == "background_layer"

    spec = build_custom_asset(
        project,
        "fish",
        "Fish-Mandarin",
        "橘子鱼",
        {"width": 48, "height": 32, "frames": 2, "max_colors": 20, "animation": "bob"},
    )
    assert spec.id == "fish-mandarin"
    assert spec.label == "橘子鱼"
    assert (spec.width, spec.height, spec.frames, spec.max_colors, spec.animation) == (48, 32, 2, 20, "bob")
    assert spec.role == "fish" and spec.processing == "fit_subject" and spec.transparent

    save_user_asset(tmp_path, spec)
    reloaded = load_project(tmp_path)
    assert "fish-mandarin" in reloaded.specs
    assert "fish-mandarin" in reloaded.custom_asset_ids
    assert reloaded.spec("fish-mandarin").to_dict() == spec.to_dict()

    with pytest.raises(ValueError, match="内置预设"):
        save_user_asset(tmp_path, replace(spec, id="fish-clown"))
    with pytest.raises(ValueError, match="未知素材分类"):
        build_custom_asset(project, "unknown", "fish-x", "X", {})
    with pytest.raises(ValueError, match="动画类型"):
        build_custom_asset(project, "fish", "fish-x", "X", {"animation": "spin"})

