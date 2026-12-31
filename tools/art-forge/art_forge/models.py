from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class AssetSpec:
    id: str
    label: str
    role: str
    kind: str
    cell: tuple[int, int]
    frames: int
    max_colors: int
    transparent: bool
    processing: str
    alignment: str
    margin: int
    animation: str
    min_coverage: float
    max_coverage: float
    corners_transparent: bool
    subject: str

    @property
    def width(self) -> int:
        return self.cell[0]

    @property
    def height(self) -> int:
        return self.cell[1]

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "AssetSpec":
        cell = raw["cell"]
        if not isinstance(cell, list) or len(cell) != 2:
            raise ValueError(f"{raw.get('id', '?')}: cell must be [width, height]")
        return cls(
            id=str(raw["id"]),
            label=str(raw["label"]),
            role=str(raw["role"]),
            kind=str(raw["kind"]),
            cell=(int(cell[0]), int(cell[1])),
            frames=int(raw["frames"]),
            max_colors=int(raw["max_colors"]),
            transparent=bool(raw["transparent"]),
            processing=str(raw["processing"]),
            alignment=str(raw.get("alignment", "center")),
            margin=int(raw.get("margin", 2)),
            animation=str(raw.get("animation", "none")),
            min_coverage=float(raw.get("min_coverage", 0.02)),
            max_coverage=float(raw.get("max_coverage", 0.95)),
            corners_transparent=bool(raw.get("corners_transparent", False)),
            subject=str(raw["subject"]),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "label": self.label,
            "role": self.role,
            "kind": self.kind,
            "cell": [self.width, self.height],
            "frames": self.frames,
            "max_colors": self.max_colors,
            "transparent": self.transparent,
            "processing": self.processing,
            "alignment": self.alignment,
            "margin": self.margin,
            "animation": self.animation,
            "min_coverage": self.min_coverage,
            "max_coverage": self.max_coverage,
            "corners_transparent": self.corners_transparent,
            "subject": self.subject,
        }


@dataclass(frozen=True)
class AssetCategory:
    id: str
    label: str
    description: str
    prefix: str
    template: AssetSpec

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "AssetCategory":
        template_raw = {
            **raw,
            "id": str(raw.get("id", "category")),
            "label": str(raw.get("label", raw.get("id", "category"))),
            "subject": str(raw.get("subject", "")),
        }
        return cls(
            id=str(raw["id"]),
            label=str(raw["label"]),
            description=str(raw.get("description", "")),
            prefix=str(raw.get("prefix") or f"{raw['id']}-"),
            template=AssetSpec.from_dict(template_raw),
        )


@dataclass
class ProjectConfig:
    root: Path
    name: str
    slug: str
    manifest_pack: str
    manifest_version: str
    grid: dict[str, list[int]]
    default_target: Path
    staging_dir: Path
    build_dir: Path
    llm_judge_threshold: float
    max_installed_bytes: int
    style: dict[str, str]
    palette_groups: dict[str, list[str]]
    palette_colors: list[str]
    specs: dict[str, AssetSpec]
    style_en: dict[str, str] = field(default_factory=dict)
    categories: dict[str, AssetCategory] = field(default_factory=dict)
    custom_asset_ids: set[str] = field(default_factory=set)

    def spec(self, asset_id: str) -> AssetSpec:
        try:
            return self.specs[asset_id]
        except KeyError as exc:
            known = ", ".join(sorted(self.specs))
            raise KeyError(f"未知资产 id: {asset_id}。可用: {known}") from exc


@dataclass
class AssetBrief:
    asset_id: str
    concept: str
    subject: str
    visual_notes: list[str]
    style_notes: list[str]
    palette_notes: str
    background_notes: str
    semantic_prompt: str
    negative_prompt: str
    judge_focus: list[str]
    used_llm: bool = False
    model: str | None = None
    provider: str | None = None
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "AssetBrief":
        return cls(
            asset_id=str(raw["asset_id"]),
            concept=str(raw.get("concept", "")),
            subject=str(raw.get("subject", "")),
            visual_notes=[str(v) for v in raw.get("visual_notes", [])],
            style_notes=[str(v) for v in raw.get("style_notes", [])],
            palette_notes=str(raw.get("palette_notes", "")),
            background_notes=str(raw.get("background_notes", "")),
            semantic_prompt=str(raw.get("semantic_prompt", "")),
            negative_prompt=str(raw.get("negative_prompt", "")),
            judge_focus=[str(v) for v in raw.get("judge_focus", [])],
            used_llm=bool(raw.get("used_llm", False)),
            model=raw.get("model"),
            provider=raw.get("provider"),
            warnings=[str(v) for v in raw.get("warnings", [])],
        )


@dataclass
class GenerationResult:
    path: Path
    provider: str
    model: str
    seed: int
    request_id: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        raw = asdict(self)
        raw["path"] = str(self.path)
        return raw

