from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw

from art_forge.llm import _extract_json
from art_forge.models import GenerationResult
from art_forge.project import load_project
from art_forge.providers.mock import MockProvider
from art_forge.qa import validate_strip
from art_forge.service import approve_candidate, get_job, install_job, run_pipeline


def test_validate_strip_rejects_semi_transparent_pixels(tmp_path: Path) -> None:
    project = load_project()
    spec = project.spec("fish-clown")
    image = Image.new("RGBA", (spec.width * spec.frames, spec.height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    for index in range(spec.frames):
        x0 = index * spec.width
        draw.rectangle((x0 + 12, 8, x0 + 52, 32), fill=(255, 145, 80, 255))
        draw.rectangle((x0 + 18, 14, x0 + 20, 16), fill=(255, 0, 0, 128))
    path = tmp_path / "bad.webp"
    image.save(path, "WEBP", lossless=True)
    report = validate_strip(path, spec, project, {})
    assert not report["valid"]
    assert any("alpha 不是二值" in issue for issue in report["issues"])


def test_end_to_end_mock_auto_install_and_validate(tmp_project, tmp_path: Path) -> None:
    target = tmp_path / "installed"
    job = run_pipeline(
        tmp_project,
        asset_id="fish-clown",
        idea="圆润活泼、橙白相间的小丑鱼",
        provider_name="mock",
        candidates_per_round=1,
        min_valid=1,
        max_rounds=1,
        use_llm=False,
        base_seed=42,
        auto_install=True,
        target=target,
    )
    assert job["status"] == "installed"
    assert job["selected"] == "candidate-001"
    assert job["install"]["bytes"] < 350 * 1024
    installed_file = target / "assets/art/fish/fish-clown.webp"
    assert installed_file.is_file()
    manifest = __import__("json").loads((target / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["pack"] == "studio.lanterntide.pixel-v4"
    entry = manifest["assets"][0]
    assert entry["id"] == "fish-clown"
    assert entry["cell"] == [64, 40]
    assert entry["source"]["humanEdited"] is False
    assert entry["source"]["provider"] == "mock"
    report = validate_strip(installed_file, tmp_project.spec("fish-clown"), tmp_project, {})
    assert report["valid"], report["issues"]


def test_manual_approval_is_required_and_rejects_invalid_candidate(tmp_project) -> None:
    job = run_pipeline(
        tmp_project,
        asset_id="clam",
        idea="紫粉贝壳",
        provider_name="mock",
        candidates_per_round=1,
        min_valid=1,
        max_rounds=1,
        use_llm=False,
        base_seed=7,
    )
    assert job["status"] == "awaiting_approval"
    assert job["recommended"] == "candidate-001"
    # install before approval must fail
    with pytest.raises(ValueError, match="尚未 approve"):
        install_job(tmp_project, job["id"])
    approved, selected = approve_candidate(tmp_project, job["id"], str(job["recommended"]))
    assert approved["status"] == "approved" and selected["id"] == "candidate-001"
    # Corrupting the persisted validity flag must block approval as a second guard.
    job_dir, disk_job = get_job(tmp_project, job["id"])
    disk_job["candidates"][0]["valid"] = False
    from art_forge.storage import write_json

    write_json(job_dir / "job.json", disk_job)
    with pytest.raises(ValueError, match="没有通过自动质检"):
        approve_candidate(tmp_project, job["id"], "candidate-001")


class FlakyProvider(MockProvider):
    """Produces one unusable all-key frame, then a valid sprite to prove retry."""

    name = "flaky-test"
    default_model = "flaky-1"

    def __init__(self) -> None:
        super().__init__()
        self.calls = 0

    def generate(self, *, prompt: str, negative_prompt: str, width: int, height: int, seed: int, output_path: Path, asset_id: str, role: str, bg_key: str | None = None, tracer=None) -> GenerationResult:
        self.calls += 1
        if self.calls == 1:
            image = Image.new("RGB", (width, height), "#FF00FF")
            image.save(output_path)
        else:
            super().generate(
                prompt=prompt,
                negative_prompt=negative_prompt,
                width=width,
                height=height,
                seed=seed,
                output_path=output_path,
                asset_id=asset_id,
                role=role,
                bg_key=bg_key,
                tracer=tracer,
            )
        return GenerationResult(output_path, self.name, self.default_model, seed, request_id=f"call-{self.calls}")


def test_pipeline_retries_after_failed_candidate(tmp_project, monkeypatch) -> None:
    import art_forge.service as service

    provider = FlakyProvider()
    monkeypatch.setattr(service, "build_provider", lambda *args, **kwargs: provider)
    job = run_pipeline(
        tmp_project,
        asset_id="fish-clown",
        idea="自动重试测试",
        provider_name="flaky-test",
        candidates_per_round=1,
        min_valid=1,
        max_rounds=2,
        use_llm=False,
        base_seed=99,
    )
    assert provider.calls == 2
    assert job["status"] == "awaiting_approval"
    assert [c["status"] for c in job["candidates"]] == ["error", "valid"]
    assert job["valid_count"] == 1 and job["recommended"] == "candidate-002"


def test_pipeline_hard_caps_generation_at_five_attempts(tmp_project) -> None:
    job = run_pipeline(
        tmp_project,
        asset_id="fish-clown",
        idea="最多五张测试",
        provider_name="mock",
        candidates_per_round=3,
        min_valid=6,
        max_rounds=3,
        use_llm=False,
        base_seed=321,
    )
    assert job["max_attempts"] == 5
    assert len(job["candidates"]) == 5
    assert job["valid_count"] == 5


class OversizedProvider(MockProvider):
    """Produces a processed strip that intentionally fails coverage QA."""

    name = "oversized-test"
    default_model = "oversized-1"

    def generate(self, *, prompt: str, negative_prompt: str, width: int, height: int, seed: int, output_path: Path, asset_id: str, role: str, bg_key: str | None = None, tracer=None) -> GenerationResult:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        image = Image.new("RGB", (width, height), "#FF00FF")
        draw = ImageDraw.Draw(image)
        draw.rectangle((32, 212, width - 32, 812), fill=(255, 145, 80), outline=(59, 36, 26), width=12)
        image.save(output_path)
        return GenerationResult(output_path, self.name, self.default_model, seed, request_id="oversized-1")


def test_manual_salvage_approves_and_installs_rejected_candidate(tmp_project, tmp_path: Path, monkeypatch) -> None:
    import art_forge.service as service

    monkeypatch.setattr(service, "build_provider", lambda *args, **kwargs: OversizedProvider())
    job = run_pipeline(
        tmp_project,
        asset_id="fish-clown",
        idea="人工捞回测试",
        provider_name="oversized-test",
        candidates_per_round=1,
        min_valid=1,
        max_rounds=1,
        use_llm=False,
        base_seed=55,
    )
    assert job["status"] == "failed" and job["recommended"] is None
    candidate = job["candidates"][0]
    assert candidate["valid"] is False and candidate["strip"]
    assert candidate["status"] == "rejected"

    with pytest.raises(ValueError, match="人工捞回"):
        approve_candidate(tmp_project, job["id"], candidate["id"])

    approved, selected = approve_candidate(tmp_project, job["id"], candidate["id"], allow_invalid=True)
    assert approved["status"] == "approved" and approved["selected"] == candidate["id"]
    assert selected["manual_override"] is True
    assert approved["manual_override"]["candidate_id"] == candidate["id"]

    target = tmp_path / "salvaged-pack"
    record = install_job(tmp_project, job["id"], target=target)
    assert record["manual_override"] is True
    assert Path(record["file"]).is_file()
    manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
    entry = next(item for item in manifest["assets"] if item["id"] == "fish-clown")
    assert entry["source"]["manualOverride"] is True
    job_dir, _ = get_job(tmp_project, job["id"])
    trace_text = (job_dir / "trace.jsonl").read_text(encoding="utf-8")
    assert "人工捞回" in trace_text


def test_llm_json_extraction_handles_fences_and_surrounding_text() -> None:
    assert _extract_json('```json\n{"score": 8.5, "accepted": true}\n```') == {"score": 8.5, "accepted": True}
    assert _extract_json('analysis before {"ok": true} trailing') == {"ok": True}


def test_every_project_asset_spec_is_pipeline_compatible(tmp_project) -> None:
    """Offline regression: every configured slot must survive mock -> normalize -> QA."""
    failures: list[str] = []
    for index, asset_id in enumerate(tmp_project.specs):
        job = run_pipeline(
            tmp_project,
            asset_id=asset_id,
            idea="全资产规格回归",
            provider_name="mock",
            candidates_per_round=1,
            min_valid=1,
            max_rounds=1,
            use_llm=False,
            base_seed=20_000 + index,
        )
        if job.get("status") != "awaiting_approval":
            issues = (job.get("candidates") or [{}])[0].get("issues", [])
            failures.append(f"{asset_id}: {issues}")
    assert not failures, "\n".join(failures)

