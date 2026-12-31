from __future__ import annotations

import os
import secrets
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .imaging import process_candidate
from .llm import LLMClient
from .models import AssetBrief, AssetSpec, ProjectConfig
from .previews import make_contact_sheet, make_judge_image, make_preview
from .project import asset_output_relpath, ensure_workspace, generation_size, load_project
from .prompts import compose_generation_prompt
from .providers import ImageProvider, build_provider
from .qa import validate_strip
from .storage import read_json, resolve_job_path, write_json, write_text
from .tracing import JobTracer


MAX_GENERATION_ATTEMPTS = 5


def _now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _relative(path: Path, root: Path) -> str:
    try:
        return str(path.resolve().relative_to(root.resolve()))
    except ValueError:
        return str(path.resolve())


def _job_dir(project: ProjectConfig, job_ref: str | Path) -> Path:
    direct = Path(job_ref)
    if direct.is_dir() and (direct / "job.json").is_file():
        return direct.resolve()
    candidate = project.staging_dir / "jobs" / str(job_ref)
    if (candidate / "job.json").is_file():
        return candidate
    raise FileNotFoundError(f"找不到 job: {job_ref}")


def get_job(project: ProjectConfig, job_ref: str | Path) -> tuple[Path, dict[str, Any]]:
    directory = _job_dir(project, job_ref)
    job = read_json(directory / "job.json")
    if not isinstance(job, dict):
        raise ValueError(f"job.json 损坏: {directory}")
    return directory, job


def list_jobs(project: ProjectConfig) -> list[dict[str, Any]]:
    base = project.staging_dir / "jobs"
    if not base.exists():
        return []
    jobs: list[dict[str, Any]] = []
    for directory in sorted(base.iterdir(), reverse=True):
        job = read_json(directory / "job.json")
        if isinstance(job, dict):
            jobs.append(job)
    return jobs


def _resolve_candidate(job: dict[str, Any], ref: str | int | None) -> dict[str, Any]:
    candidates = job.get("candidates") or []
    if not candidates:
        raise ValueError("该 job 没有候选")
    if ref is None:
        ref = job.get("recommended")
    if isinstance(ref, int):
        index = ref - 1
        if 0 <= index < len(candidates):
            return candidates[index]
        raise IndexError(f"候选序号超出范围: {ref}")
    text = str(ref)
    if text.isdigit():
        index = int(text) - 1
        if 0 <= index < len(candidates):
            return candidates[index]
    for candidate in candidates:
        if candidate["id"] == text:
            return candidate
    raise ValueError(f"找不到候选: {ref}")


def run_pipeline(
    project: ProjectConfig,
    *,
    job_id: str | None = None,
    asset_id: str,
    idea: str,
    references: list[Path] | None = None,
    provider_name: str | None = None,
    model: str | None = None,
    candidates_per_round: int = 4,
    min_valid: int = 2,
    max_rounds: int = 3,
    use_llm: bool = True,
    use_rembg: bool = False,
    base_seed: int | None = None,
    auto_install: bool = False,
    target: Path | None = None,
    extra_request: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if candidates_per_round < 1:
        raise ValueError("candidates_per_round 必须 >= 1")
    if min_valid < 1:
        raise ValueError("min_valid 必须 >= 1")
    if max_rounds < 1:
        raise ValueError("max_rounds 必须 >= 1")
    spec = project.spec(asset_id)
    ensure_workspace(project)
    references = [path.expanduser().resolve() for path in (references or [])]
    missing = [str(path) for path in references if not path.is_file()]
    if missing:
        raise FileNotFoundError(f"参考图不存在: {', '.join(missing)}")

    job_id = job_id or f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{asset_id}-{secrets.token_hex(3)}"
    job_dir = project.staging_dir / "jobs" / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    tracer = JobTracer(job_dir, job_id)
    tracer.record(
        "job.start",
        "初始化素材生成任务",
        request={
            "asset_id": spec.id,
            "idea": idea,
            "references": [str(path) for path in references],
            "provider": provider_name,
            "model": model,
            "candidates": candidates_per_round,
            "min_valid": min_valid,
            "rounds": max_rounds,
            "use_llm": use_llm,
            "use_rembg": use_rembg,
            "auto_install": auto_install,
            "target": str(target.expanduser().resolve()) if target else None,
        },
        response={"job_dir": str(job_dir)},
    )

    llm = LLMClient(project, tracer=tracer)
    brief: AssetBrief
    if use_llm:
        brief = llm.build_brief(spec, idea, references)
    else:
        from .prompts import build_fallback_brief

        brief = build_fallback_brief(project, spec, idea)
        tracer.record(
            "llm.brief",
            "使用模板生成美术 Brief",
            status="skipped",
            request={"asset_id": spec.id, "idea": idea, "use_llm": False},
            response=brief.to_dict(),
        )
    prompt = compose_generation_prompt(brief, spec, project)
    tracer.record(
        "prompt.final",
        "组装最终图像 Prompt",
        request={
            "asset_id": spec.id,
            "cell": [spec.width, spec.height],
            "frames": spec.frames,
            "max_colors": spec.max_colors,
            "transparent": spec.transparent,
            "provider": provider_name,
            "model": model,
        },
        response={
            "prompt": prompt,
            "negative_prompt": brief.negative_prompt,
            "prompt_chars": len(prompt),
        },
    )
    write_json(job_dir / "brief.json", brief.to_dict())
    write_text(job_dir / "prompt.txt", prompt)

    provider: ImageProvider = build_provider(provider_name, model=model, palette=project.palette_colors)
    gen_width, gen_height = generation_size(spec)
    bg_key = "#FF00FF" if spec.transparent else None
    resolved_provider_model = getattr(provider, "model", model or provider.default_model)
    tracer.record(
        "provider.config",
        "解析图像供应商与生成尺寸",
        request={"provider": provider_name, "model": model},
        response={
            "provider": provider.name,
            "model": resolved_provider_model,
            "generation_size": [gen_width, gen_height],
            "bg_key": bg_key,
        },
        meta={"provider": provider.name, "model": resolved_provider_model},
    )
    seed_start = base_seed if base_seed is not None else secrets.randbelow(2_000_000_000)
    max_total = min(candidates_per_round * max_rounds, MAX_GENERATION_ATTEMPTS)
    candidate_records: list[dict[str, Any]] = []
    valid_count = 0
    attempt = 0
    warnings: list[str] = list(brief.warnings)

    request_record: dict[str, Any] = {
        "provider": provider_name,
        "model": model,
        "candidates": candidates_per_round,
        "min_valid": min_valid,
        "rounds": max_rounds,
        "use_llm": use_llm,
        "use_rembg": use_rembg,
        "base_seed": seed_start,
        "auto_install": auto_install,
        "target": str(target.expanduser().resolve()) if target else None,
    }
    if extra_request:
        request_record.update(extra_request)

    job: dict[str, Any] = {
        "schema_version": 1,
        "id": job_id,
        "created_at": _now(),
        "status": "running",
        "asset": {
            "id": spec.id,
            "label": spec.label,
            "role": spec.role,
            "kind": spec.kind,
            "cell": [spec.width, spec.height],
            "frames": spec.frames,
            "max_colors": spec.max_colors,
            "transparent": spec.transparent,
        },
        "idea": idea,
        "references": [str(path) for path in references],
        "request": request_record,
        "provider": {"name": provider.name, "model": resolved_provider_model},
        "generation_size": [gen_width, gen_height],
        "max_attempts": max_total,
        "base_seed": seed_start,
        "brief": "brief.json",
        "prompt": "prompt.txt",
        "trace": "trace.jsonl",
        "candidates": candidate_records,
        "valid_count": 0,
        "min_valid": min_valid,
        "recommended": None,
        "selected": None,
        "warnings": warnings,
    }
    write_json(job_dir / "job.json", job)

    for round_index in range(max_rounds):
        for round_candidate in range(candidates_per_round):
            if len(candidate_records) >= max_total or valid_count >= min_valid:
                break
            attempt += 1
            candidate_id = f"candidate-{attempt:03d}"
            candidate_dir = job_dir / "candidates" / candidate_id
            processed_dir = job_dir / "processed" / candidate_id
            preview_path = job_dir / "previews" / candidate_id / "preview.png"
            raw_path = candidate_dir / "raw.png"
            seed = seed_start + round_index * 10_000 + round_candidate
            started = time.monotonic()
            record: dict[str, Any] = {
                "id": candidate_id,
                "attempt": attempt,
                "round": round_index + 1,
                "seed": seed,
                "status": "generating",
                "valid": False,
                "score": 0.0,
            }
            try:
                tracer.record(
                    "image.generate",
                    f"开始生成候选 {candidate_id}",
                    status="started",
                    request={
                        "candidate_id": candidate_id,
                        "attempt": attempt,
                        "round": round_index + 1,
                        "seed": seed,
                        "size": [gen_width, gen_height],
                        "provider": provider.name,
                        "model": getattr(provider, "model", model or provider.default_model),
                    },
                )
                generation = provider.generate(
                    prompt=prompt,
                    negative_prompt=brief.negative_prompt,
                    width=gen_width,
                    height=gen_height,
                    seed=seed,
                    output_path=raw_path,
                    asset_id=spec.id,
                    role=spec.role,
                    bg_key=bg_key,
                    tracer=tracer,
                )
                tracer.record(
                    "image.generate",
                    f"候选 {candidate_id} 生成完成",
                    request={"candidate_id": candidate_id, "model": generation.model},
                    response={
                        "path": _relative(generation.path, job_dir),
                        "request_id": generation.request_id,
                        "metadata": generation.metadata,
                    },
                    duration_ms=(time.monotonic() - started) * 1000,
                    meta={"candidate_id": candidate_id, "provider": generation.provider, "model": generation.model},
                )
                record.update(
                    {
                        "raw": _relative(raw_path, job_dir),
                        "provider": generation.provider,
                        "model": generation.model,
                        "request_id": generation.request_id,
                        "generation_metadata": generation.metadata,
                        "generation_seconds": round(time.monotonic() - started, 2),
                    }
                )
                process_started = time.monotonic()
                processed = process_candidate(
                    raw_path,
                    spec,
                    project,
                    processed_dir,
                    bg_key=bg_key,
                    use_rembg=use_rembg,
                )
                tracer.record(
                    "image.process",
                    f"规范化候选 {candidate_id}",
                    request={
                        "candidate_id": candidate_id,
                        "source": _relative(raw_path, job_dir),
                        "cell": [spec.width, spec.height],
                        "frames": spec.frames,
                        "max_colors": spec.max_colors,
                        "transparent": spec.transparent,
                        "processing": spec.processing,
                        "alignment": spec.alignment,
                        "animation": spec.animation,
                        "bg_key": bg_key,
                        "use_rembg": use_rembg,
                    },
                    response={"metrics": processed.metrics, "strip": _relative(processed.strip_path, job_dir)},
                    duration_ms=(time.monotonic() - process_started) * 1000,
                    meta={"candidate_id": candidate_id},
                )
                record.update(
                    {
                        "master": _relative(processed.master_path, job_dir),
                        "strip": _relative(processed.strip_path, job_dir),
                        "frames": [_relative(path, job_dir) for path in processed.frames],
                        "processing_metrics": processed.metrics,
                    }
                )
                # Preview the neutral master, not the full multi-frame strip, so small
                # actor sprites remain large enough for useful human/vision review.
                preview = make_preview(processed.master_path, spec, preview_path)
                record["preview"] = _relative(preview, job_dir)
                judge_path = make_judge_image(processed.master_path, spec, processed_dir / "judge.png")
                record["judge_image"] = _relative(judge_path, job_dir)
                qa_started = time.monotonic()
                qa = validate_strip(processed.strip_path, spec, project, processed.metrics)
                tracer.record(
                    "qa.program",
                    f"程序机检候选 {candidate_id}",
                    status="success" if qa.get("valid") else "error",
                    request={
                        "candidate_id": candidate_id,
                        "expected_size": [spec.width * spec.frames, spec.height],
                        "frames": spec.frames,
                        "max_colors": spec.max_colors,
                        "transparent": spec.transparent,
                        "min_coverage": spec.min_coverage,
                        "max_coverage": spec.max_coverage,
                    },
                    response=qa,
                    duration_ms=(time.monotonic() - qa_started) * 1000,
                    meta={"candidate_id": candidate_id},
                )
                record["qa"] = qa
                judge = (
                    llm.judge_candidate(spec, brief, judge_path)
                    if use_llm
                    else {"accepted": True, "score": 10.0, "issues": [], "strengths": ["未启用视觉审稿"], "skipped": True}
                )
                if not use_llm:
                    tracer.record(
                        "llm.judge",
                        "跳过视觉审稿",
                        status="skipped",
                        request={"candidate_id": candidate_id, "use_llm": False},
                        response=judge,
                    )
                record["judge"] = judge
                record["score"] = float(judge.get("score", 0.0))
                issues = list(qa.get("issues", [])) + list(judge.get("issues", []))
                record["issues"] = issues
                record["valid"] = bool(qa.get("valid") and judge.get("accepted", True))
                record["status"] = "valid" if record["valid"] else "rejected"
                if record["valid"]:
                    valid_count += 1
            except Exception as exc:  # noqa: BLE001 - rejected candidates are part of the zero-manual retry loop
                record["status"] = "error"
                record["issues"] = [f"{type(exc).__name__}: {exc}"]
                record["generation_seconds"] = round(time.monotonic() - started, 2)
                warnings.append(f"{candidate_id}: {type(exc).__name__}: {exc}")
                tracer.record(
                    "candidate.error",
                    f"候选 {candidate_id} 处理失败",
                    status="error",
                    request={"candidate_id": candidate_id, "seed": seed, "attempt": attempt},
                    error=f"{type(exc).__name__}: {exc}",
                    duration_ms=(time.monotonic() - started) * 1000,
                    meta={"candidate_id": candidate_id},
                )
            candidate_records.append(record)
            find_brief = brief
            candidate_dir.mkdir(parents=True, exist_ok=True)
            write_json(candidate_dir / "candidate.json", record)
            job["valid_count"] = valid_count
            job["warnings"] = warnings
            write_json(job_dir / "job.json", job)
            write_json(job_dir / "brief.json", find_brief.to_dict())
        if len(candidate_records) >= max_total or valid_count >= min_valid:
            break

    valid_candidates = [record for record in candidate_records if record.get("valid")]
    valid_candidates.sort(key=lambda record: (-float(record.get("score", 0)), record["attempt"]))
    job["recommended"] = valid_candidates[0]["id"] if valid_candidates else None
    job["valid_count"] = len(valid_candidates)
    job["status"] = "awaiting_approval" if valid_candidates else "failed"
    job["finished_at"] = _now()
    job["warnings"] = warnings
    sheet_path = make_contact_sheet(job_dir, candidate_records, job_dir / "contact-sheet.png")
    if sheet_path:
        job["contact_sheet"] = "contact-sheet.png"
    write_json(job_dir / "job.json", job)

    if auto_install:
        if not job["recommended"]:
            job["status"] = "failed_install_no_valid_candidate"
            write_json(job_dir / "job.json", job)
            return job
        approve_candidate(project, job_id, str(job["recommended"]))
        install = install_job(project, job_id, target=target)
        _, job = get_job(project, job_id)
        job["install"] = install
    return job


def approve_candidate(
    project: ProjectConfig,
    job_ref: str | Path,
    candidate_ref: str | int,
    *,
    allow_invalid: bool = False,
) -> tuple[dict[str, Any], dict[str, Any]]:
    job_dir, job = get_job(project, job_ref)
    candidate = _resolve_candidate(job, candidate_ref)
    is_valid = bool(candidate.get("valid"))
    manual_override = not is_valid
    if manual_override and not allow_invalid:
        raise ValueError(f"候选 {candidate['id']} 没有通过自动质检，不能批准；如需抢救请显式使用人工捞回")
    if manual_override:
        strip_path = resolve_job_path(job_dir, candidate.get("strip"))
        if not strip_path or not strip_path.is_file():
            raise ValueError(f"候选 {candidate['id']} 没有可安装的帧条，无法人工捞回")
        candidate["manual_override"] = True
        candidate_path = job_dir / "candidates" / str(candidate["id"]) / "candidate.json"
        if candidate_path.is_file():
            write_json(candidate_path, candidate)
        job["manual_override"] = {
            "candidate_id": candidate["id"],
            "at": _now(),
            "score": candidate.get("score", 0.0),
            "issues": list(candidate.get("issues") or []),
            "reason": "manual_salvage_after_qa_reject",
        }
    else:
        job.pop("manual_override", None)
    job["selected"] = candidate["id"]
    job["status"] = "approved"
    job["approved_at"] = _now()
    write_json(job_dir / "job.json", job)
    approval = {
        "job_id": job["id"],
        "asset_id": job["asset"]["id"],
        "candidate_id": candidate["id"],
        "approved_at": job["approved_at"],
        "score": candidate.get("score", 0.0),
        "manual_override": manual_override,
    }
    write_json(job_dir / "approved.json", approval)
    JobTracer(job_dir, job["id"]).record(
        "asset.approve",
        "人工捞回并批准候选素材" if manual_override else "批准候选素材",
        request={
            "job_id": job["id"],
            "asset_id": job["asset"]["id"],
            "candidate": candidate["id"],
            "manual_override": manual_override,
        },
        response=approval,
    )
    return job, candidate


def build_manifest_entry(project: ProjectConfig, job: dict[str, Any], spec: AssetSpec, candidate: dict[str, Any]) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "id": spec.id,
        "role": spec.role,
        "layer": spec.kind,
        "file": asset_output_relpath(spec),
        "cell": [spec.width, spec.height],
        "frames": spec.frames,
        "maxColors": spec.max_colors,
        "transparent": spec.transparent,
        "processing": spec.processing,
        "runtimeAnimation": spec.animation,
        "anchors": {
            "center": [spec.width // 2, spec.height // 2],
            "baseline": spec.height - spec.margin,
            "alignment": spec.alignment,
        },
        "lod": "master",
        "source": {
            "method": "ai-assisted-mock" if candidate.get("provider") == "mock" else "ai-assisted",
            "provider": candidate.get("provider"),
            "model": candidate.get("model"),
            "seed": candidate.get("seed"),
            "jobId": job["id"],
            "candidateId": candidate["id"],
            "humanEdited": False,
            "license": "project-owned",
            "manualOverride": bool((job.get("manual_override") or {}).get("candidate_id") == candidate.get("id")),
        },
    }
    if spec.frames > 1:
        entry["loopStart"] = 0
    return entry


def _atomic_copy(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    temp = target.with_name(f".{target.name}.{secrets.token_hex(4)}.tmp")
    shutil.copyfile(source, temp)
    os.replace(temp, target)


def install_job(project: ProjectConfig, job_ref: str | Path, target: Path | None = None) -> dict[str, Any]:
    job_dir, job = get_job(project, job_ref)
    if not job.get("selected"):
        raise ValueError("该 job 尚未 approve；先运行 art-forge approve，或 run 时加 --auto-install")
    candidate = _resolve_candidate(job, str(job["selected"]))
    manual_override = bool(
        (job.get("manual_override") or {}).get("candidate_id") == candidate.get("id")
    )
    if not candidate.get("valid") and not manual_override:
        raise ValueError("已选候选不是有效候选，拒绝安装")
    spec = project.spec(job["asset"]["id"])
    target_root = (target.expanduser().resolve() if target else project.default_target)
    strip_source = resolve_job_path(job_dir, candidate.get("strip"))
    if not strip_source or not strip_source.is_file():
        raise FileNotFoundError("找不到候选 strip.webp")
    output_path = target_root / asset_output_relpath(spec)
    _atomic_copy(strip_source, output_path)

    manifest_path = target_root / "manifest.json"
    manifest = read_json(manifest_path)
    if not isinstance(manifest, dict):
        manifest = {
            "pack": project.manifest_pack,
            "version": project.manifest_version,
            "grid": {
                "sceneUnit": project.grid["scene_unit"],
                "masterArt": project.grid["master_art"],
                "compactArt": project.grid["compact_art"],
            },
            "assets": [],
        }
    entry = build_manifest_entry(project, job, spec, candidate)
    assets = [item for item in manifest.get("assets", []) if item.get("id") != spec.id]
    assets.append(entry)
    assets.sort(key=lambda item: item["id"])
    manifest["assets"] = assets
    manifest["pack"] = project.manifest_pack
    manifest["version"] = project.manifest_version
    manifest["grid"] = {
        "sceneUnit": project.grid["scene_unit"],
        "masterArt": project.grid["master_art"],
        "compactArt": project.grid["compact_art"],
    }
    write_json(manifest_path, manifest)

    install_record = {
        "job_id": job["id"],
        "asset_id": spec.id,
        "candidate_id": candidate["id"],
        "installed_at": _now(),
        "target_root": str(target_root),
        "file": str(output_path),
        "manifest": str(manifest_path),
        "bytes": output_path.stat().st_size,
        "manual_override": manual_override,
    }
    job["status"] = "installed"
    job["install"] = install_record
    write_json(job_dir / "job.json", job)
    write_json(job_dir / "install.json", install_record)
    JobTracer(job_dir, job["id"]).record(
        "asset.install",
        "安装素材到 v4 资源包",
        request={
            "job_id": job["id"],
            "asset_id": spec.id,
            "candidate": candidate["id"],
            "target": str(target_root),
            "manual_override": manual_override,
        },
        response=install_record,
    )
    return install_record


def project_doctor(project: ProjectConfig) -> list[dict[str, Any]]:
    llm = LLMClient(project)
    checks: list[dict[str, Any]] = [
        {"name": "project_root", "ok": True, "detail": str(project.root)},
        {"name": "asset_specs", "ok": len(project.specs) >= 25, "detail": f"{len(project.specs)} 个资产规格"},
        {"name": "palette", "ok": len(project.palette_colors) >= 24, "detail": f"{len(project.palette_colors)} 个母色"},
        {"name": "target_dir", "ok": True, "detail": str(project.default_target)},
        {
            "name": "llm",
            "ok": llm.configured,
            "detail": llm.config_summary if llm.configured else f"{llm.provider} 未配置（将回退模板提示词）",
        },
        {
            "name": "moark",
            "ok": bool(os.environ.get("MOARK_API_KEY")),
            "detail": f"{os.environ.get('MOARK_MODEL', 'flux-3-image-klein')} @ {os.environ.get('MOARK_BASE_URL', 'https://api.moark.com/v1')}",
        },
        {"name": "fal_flux", "ok": bool(os.environ.get("FAL_KEY")), "detail": os.environ.get("FAL_FLUX_MODEL", "fal-ai/flux/dev")},
        {"name": "replicate", "ok": bool(os.environ.get("REPLICATE_API_TOKEN")), "detail": os.environ.get("REPLICATE_MODEL", "black-forest-labs/flux-schnell")},
        {"name": "mock_provider", "ok": True, "detail": "离线 dry-run 可用"},
    ]
    return checks


def validate_pack(project: ProjectConfig, pack_root: Path) -> dict[str, Any]:
    """Validate an installed v4 pack and return both machine and display-friendly results."""
    manifest_path = pack_root / "manifest.json"
    manifest = read_json(manifest_path)
    if not isinstance(manifest, dict) or not isinstance(manifest.get("assets"), list):
        return {
            "valid": False,
            "pack": None,
            "root": str(pack_root),
            "manifest": str(manifest_path),
            "assets": [],
            "errors": [f"缺少 manifest.json 或 assets: {pack_root}"],
            "asset_count": 0,
        }
    if not manifest["assets"]:
        return {
            "valid": False,
            "pack": manifest.get("pack"),
            "root": str(pack_root),
            "manifest": str(manifest_path),
            "assets": [],
            "errors": [f"manifest 暂无资产: {pack_root}"],
            "asset_count": 0,
        }

    errors: list[str] = []
    seen: set[str] = set()
    results: list[dict[str, Any]] = []
    for entry in manifest["assets"]:
        asset_id = str(entry.get("id", ""))
        item: dict[str, Any] = {
            "id": asset_id,
            "valid": False,
            "size": None,
            "bytes": None,
            "colors": None,
            "issues": [],
        }
        if asset_id in seen:
            item["issues"].append("重复资产 id")
            results.append(item)
            errors.append(f"重复资产 id: {asset_id}")
            continue
        seen.add(asset_id)
        try:
            spec = project.spec(asset_id)
        except KeyError as exc:
            item["issues"].append(str(exc))
            results.append(item)
            errors.append(str(exc))
            continue
        expected_file = asset_output_relpath(spec)
        metadata_issues: list[str] = []
        if entry.get("cell") != [spec.width, spec.height]:
            metadata_issues.append(f"manifest cell 应为 {[spec.width, spec.height]}，实际 {entry.get('cell')}")
        if entry.get("frames") != spec.frames:
            metadata_issues.append(f"manifest frames 应为 {spec.frames}，实际 {entry.get('frames')}")
        if entry.get("role") != spec.role:
            metadata_issues.append(f"manifest role 应为 {spec.role}，实际 {entry.get('role')}")
        if entry.get("file") != expected_file:
            metadata_issues.append(f"manifest file 应为 {expected_file}，实际 {entry.get('file')}")
        path = pack_root / str(entry.get("file", ""))
        if not path.is_file():
            metadata_issues.append(f"文件不存在: {path}")
            item["issues"] = metadata_issues
            item["file"] = str(path)
            results.append(item)
            errors.extend(f"{asset_id}: {issue}" for issue in metadata_issues)
            continue
        try:
            report = validate_strip(path, spec, project, {})
        except Exception as exc:  # noqa: BLE001
            metadata_issues.append(f"{type(exc).__name__}: {exc}")
            item["issues"] = metadata_issues
            item["file"] = str(path)
            results.append(item)
            errors.extend(f"{asset_id}: {issue}" for issue in metadata_issues)
            continue
        issues = [*metadata_issues, *list(report.get("issues", []))]
        metrics = report.get("metrics", {})
        item.update(
            {
                "valid": not issues,
                "size": metrics.get("actual_size"),
                "bytes": metrics.get("file_bytes"),
                "colors": metrics.get("opaque_colors"),
                "issues": issues,
                "file": str(path),
            }
        )
        results.append(item)
        errors.extend(f"{asset_id}: {issue}" for issue in issues)
    return {
        "valid": not errors,
        "pack": manifest.get("pack"),
        "root": str(pack_root),
        "manifest": str(manifest_path),
        "assets": results,
        "errors": errors,
        "asset_count": len(results),
    }


def load_and_doctor(project_root: str | Path | None = None) -> tuple[ProjectConfig, list[dict[str, Any]]]:
    project = load_project(project_root)
    return project, project_doctor(project)

