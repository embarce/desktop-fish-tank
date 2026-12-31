from __future__ import annotations

import json
import os
import re
import secrets
from pathlib import Path
from typing import Any, Iterable

from dotenv import load_dotenv

from .models import AssetCategory, AssetSpec, ProjectConfig
from .storage import write_json


def find_project_root(explicit: str | Path | None = None) -> Path:
    if explicit:
        return Path(explicit).expanduser().resolve()
    env_root = os.environ.get("ART_FORGE_ROOT", "").strip()
    if env_root:
        return Path(env_root).expanduser().resolve()
    candidates: list[Path] = [Path.cwd().resolve(), *Path.cwd().resolve().parents]
    candidates.extend([Path(__file__).resolve().parent.parent, *Path(__file__).resolve().parent.parent.parents])
    for candidate in candidates:
        if (candidate / "configs" / "project.json").is_file():
            return candidate
    raise FileNotFoundError("找不到 configs/project.json；请使用 --project-root 或 ART_FORGE_ROOT")


def _read_json(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def _dedupe(items: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        lowered = item.lower()
        if lowered not in seen:
            seen.add(lowered)
            out.append(lowered)
    return out


def load_project(explicit_root: str | Path | None = None) -> ProjectConfig:
    root = find_project_root(explicit_root)
    local_env = root / ".env.local"
    env_file = local_env if local_env.is_file() else root / ".env"
    if env_file.is_file():
        # Real process environment variables keep highest priority; .env.local is
        # the preferred ignored file for this developer's local API credentials.
        load_dotenv(env_file, override=False)
    raw = _read_json(root / "configs" / "project.json")
    palette_raw = _read_json(root / "configs" / "palette.json")
    specs_raw = _read_json(root / "configs" / "asset_specs.json")
    categories_raw = _read_json(root / "configs" / "asset_categories.json") if (root / "configs" / "asset_categories.json").is_file() else {"categories": []}

    categories: dict[str, AssetCategory] = {}
    for item in categories_raw.get("categories", []):
        category = AssetCategory.from_dict(item)
        if category.id in categories:
            raise ValueError(f"重复素材分类 id: {category.id}")
        categories[category.id] = category

    specs: dict[str, AssetSpec] = {}
    for item in specs_raw["assets"]:
        spec = AssetSpec.from_dict(item)
        if spec.id in specs:
            raise ValueError(f"重复资产 id: {spec.id}")
        specs[spec.id] = spec

    custom_asset_ids: set[str] = set()
    user_assets_path = root / "configs" / "user_assets.json"
    if user_assets_path.is_file():
        user_assets_raw = _read_json(user_assets_path)
        for item in user_assets_raw.get("assets", []):
            spec = AssetSpec.from_dict(item)
            if spec.id in specs:
                raise ValueError(f"自定义素材 id 与已有素材冲突: {spec.id}")
            specs[spec.id] = spec
            custom_asset_ids.add(spec.id)

    groups = {name: _dedupe(colors) for name, colors in palette_raw["groups"].items()}
    colors = _dedupe(color for values in groups.values() for color in values)
    target_raw = os.environ.get("ART_FORGE_TARGET", raw["default_target"])
    target = Path(target_raw).expanduser()
    if not target.is_absolute():
        target = (root / target).resolve()
    staging = Path(raw.get("staging_dir", "staging"))
    if not staging.is_absolute():
        staging = (root / staging).resolve()
    build = Path(raw.get("build_dir", "art-build"))
    if not build.is_absolute():
        build = (root / build).resolve()

    return ProjectConfig(
        root=root,
        name=str(raw["name"]),
        slug=str(raw["slug"]),
        manifest_pack=str(raw["manifest_pack"]),
        manifest_version=str(raw["manifest_version"]),
        grid={key: [int(v) for v in value] for key, value in raw["grid"].items()},
        default_target=target,
        staging_dir=staging,
        build_dir=build,
        llm_judge_threshold=float(raw.get("llm_judge_threshold", 7.0)),
        max_installed_bytes=int(raw.get("max_installed_bytes", 350 * 1024)),
        style={key: str(value) for key, value in raw["style"].items()},
        style_en={key: str(value) for key, value in (raw.get("style_en") or {}).items()},
        palette_groups=groups,
        palette_colors=colors,
        specs=specs,
        categories=categories,
        custom_asset_ids=custom_asset_ids,
    )


def ensure_workspace(project: ProjectConfig) -> None:
    project.staging_dir.mkdir(parents=True, exist_ok=True)
    project.build_dir.mkdir(parents=True, exist_ok=True)


def generation_size(spec: AssetSpec) -> tuple[int, int]:
    ratio = spec.width / spec.height
    if ratio > 1.8:
        return (1344, 768)
    if ratio < 0.56:
        return (768, 1344)
    if spec.kind in {"background", "layer", "scene"}:
        return (1024, 896)
    return (1024, 1024)


def asset_output_relpath(spec: AssetSpec) -> str:
    return f"assets/art/{spec.role}/{spec.id}.webp"


def category_id_for_spec(project: ProjectConfig, spec: AssetSpec) -> str:
    if spec.role == "background":
        preferred = "background_layer" if spec.kind == "layer" else "background"
        if preferred in project.categories:
            return preferred
    if spec.role in project.categories:
        return spec.role
    return next(iter(project.categories), spec.role)


def _override_int(overrides: dict[str, Any], key: str, default: int, minimum: int, maximum: int) -> int:
    if key not in overrides or overrides[key] in (None, ""):
        return default
    try:
        value = int(overrides[key])
    except (TypeError, ValueError) as exc:
        raise ValueError(f"素材规格 {key} 必须是整数") from exc
    if not (minimum <= value <= maximum):
        raise ValueError(f"素材规格 {key} 必须在 {minimum} 到 {maximum} 之间")
    return value


def build_custom_asset(
    project: ProjectConfig,
    category_id: str,
    asset_id: str,
    label: str,
    overrides: dict[str, Any] | None = None,
) -> AssetSpec:
    category = project.categories.get(str(category_id).strip())
    if not category:
        known = "、".join(project.categories) or "无"
        raise ValueError(f"未知素材分类: {category_id}。可用: {known}")
    overrides = overrides or {}
    raw_id = re.sub(r"[^a-z0-9_-]+", "-", str(asset_id or "").strip().lower()).strip("-_")
    if not raw_id:
        raw_id = f"{category.prefix}{secrets.token_hex(3)}"
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", raw_id):
        raise ValueError("素材 ID 只能包含小写字母、数字、连字符和下划线，长度 1 到 64，且不能以符号开头")
    clean_label = str(label or "").strip() or raw_id
    if len(clean_label) > 60:
        raise ValueError("素材名称不能超过 60 个字符")

    template = category.template
    width = _override_int(overrides, "width", template.width, 8, 1024)
    height = _override_int(overrides, "height", template.height, 8, 1024)
    frames = _override_int(overrides, "frames", template.frames, 1, 16)
    max_colors = _override_int(
        overrides,
        "max_colors",
        template.max_colors,
        4,
        max(4, min(64, len(project.palette_colors))),
    )
    animation = str(overrides.get("animation") or template.animation).strip()
    if animation not in {"none", "tail_wave", "bob"}:
        raise ValueError(f"不支持的动画类型: {animation}（可用: none, tail_wave, bob）")
    return AssetSpec(
        id=raw_id,
        label=clean_label,
        role=template.role,
        kind=template.kind,
        cell=(width, height),
        frames=frames,
        max_colors=max_colors,
        transparent=template.transparent,
        processing=template.processing,
        alignment=template.alignment,
        margin=template.margin,
        animation=animation,
        min_coverage=template.min_coverage,
        max_coverage=template.max_coverage,
        corners_transparent=template.corners_transparent,
        subject=template.subject,
    )


def save_user_asset(project_root: Path, spec: AssetSpec) -> Path:
    root = Path(project_root).resolve()
    builtin_raw = _read_json(root / "configs" / "asset_specs.json")
    builtin_ids = {str(item.get("id")) for item in builtin_raw.get("assets", [])}
    if spec.id in builtin_ids:
        raise ValueError(f"素材 ID 与内置预设冲突: {spec.id}，请换一个新 ID")
    path = root / "configs" / "user_assets.json"
    payload = _read_json(path) if path.is_file() else {"assets": []}
    assets = [item for item in payload.get("assets", []) if str(item.get("id")) != spec.id]
    assets.append(spec.to_dict())
    assets.sort(key=lambda item: str(item.get("id", "")))
    payload["assets"] = assets
    write_json(path, payload)
    return path

