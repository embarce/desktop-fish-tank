from __future__ import annotations

import json
import mimetypes
import os
import re
import secrets
import threading
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import __version__
from .llm import LLMClient
from .project import (
    build_custom_asset,
    category_id_for_spec,
    ensure_workspace,
    load_project,
    save_user_asset,
)
from .providers import build_provider
from .service import (
    approve_candidate,
    get_job,
    install_job,
    list_jobs,
    project_doctor,
    run_pipeline,
    validate_pack,
)
from .storage import read_json, write_json
from .tracing import JobTracer, read_trace


STATIC_DIR = Path(__file__).resolve().parent / "web" / "static"
REFERENCE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
MAX_UPLOAD_BYTES = 20 * 1024 * 1024
ACTIVE_STATUSES = {"queued", "running"}


class ApproveRequest(BaseModel):
    candidate: str | int | None = None
    force: bool = False


class InstallRequest(BaseModel):
    target: str | None = None


class ValidateRequest(BaseModel):
    root: str | None = None


def _now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _repo_root(project_root: Path) -> Path:
    for candidate in (project_root, *project_root.parents):
        if (candidate / "package.json").is_file() and (candidate / "docs").is_dir():
            return candidate
    return project_root


def _discover_references(project_root: Path) -> list[dict[str, Any]]:
    project = load_project(project_root)
    repository = _repo_root(project.root)
    directories = [repository / "docs" / "art", project.root / "references"]
    found: list[tuple[str, str, float, int]] = []
    seen: set[Path] = set()
    for directory in directories:
        if not directory.is_dir():
            continue
        for path in directory.rglob("*"):
            if not path.is_file() or path.suffix.lower() not in REFERENCE_SUFFIXES:
                continue
            resolved = path.resolve()
            if resolved in seen or any(part.startswith(".") for part in resolved.parts):
                continue
            seen.add(resolved)
            try:
                ref_id = resolved.relative_to(repository).as_posix()
            except ValueError:
                ref_id = resolved.relative_to(project.root).as_posix()
            found.append((ref_id, resolved.name, resolved.stat().st_mtime, resolved.stat().st_size))
    found.sort(key=lambda item: (-item[2], item[0]))
    return [
        {"id": ref_id, "label": name, "bytes": size, "group": ref_id.split("/", 2)[1] if "/" in ref_id else "reference"}
        for ref_id, name, _mtime, size in found
    ]


def _reference_path(project_root: Path, ref_id: str) -> Path | None:
    project = load_project(project_root)
    repository = _repo_root(project.root)
    candidates = [repository / ref_id, project.root / ref_id]
    for candidate in candidates:
        resolved = candidate.resolve()
        if not resolved.is_file() or resolved.suffix.lower() not in REFERENCE_SUFFIXES:
            continue
        allowed_roots = [(repository / "docs" / "art").resolve(), (project.root / "references").resolve()]
        if any(resolved == root or resolved.is_relative_to(root) for root in allowed_roots):
            return resolved
    return None


def _provider_status(provider: dict[str, Any]) -> dict[str, Any]:
    env_name = str(provider.get("api_key_env") or "")
    env_names = [env_name] if env_name else []
    if provider.get("id") == "google":
        env_names.append("GOOGLE_API_KEY")
    ready = provider.get("id") == "mock" or any(bool(os.environ.get(name)) for name in env_names)
    return {**provider, "ready": ready}


def _resolve_target(project_root: Path, value: str | Path | None) -> Path | None:
    if value is None or str(value).strip() == "":
        return None
    path = Path(str(value)).expanduser()
    if not path.is_absolute():
        path = (project_root / path).resolve()
    return path


def _safe_filename(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(value).name).strip("-._")
    return cleaned or f"reference-{secrets.token_hex(3)}.png"


def _file_url(job_id: str, relative: str | None) -> str | None:
    if not relative:
        return None
    return f"/api/jobs/{quote(job_id)}/file/{quote(relative, safe='/')}"


def _decorate_job(job: dict[str, Any]) -> dict[str, Any]:
    job_id = str(job["id"])
    decorated = json.loads(json.dumps(job, ensure_ascii=False))
    decorated["is_active"] = decorated.get("status") in ACTIVE_STATUSES
    decorated["contact_sheet_url"] = _file_url(job_id, decorated.get("contact_sheet"))
    decorated["trace_url"] = f"/api/jobs/{quote(job_id)}/trace"
    for candidate in decorated.get("candidates") or []:
        candidate["urls"] = {
            "raw": _file_url(job_id, candidate.get("raw")),
            "master": _file_url(job_id, candidate.get("master")),
            "strip": _file_url(job_id, candidate.get("strip")),
            "preview": _file_url(job_id, candidate.get("preview")),
        }
    return decorated


def _schedule_job(
    app: FastAPI,
    project_root: Path,
    request: dict[str, Any],
    *,
    references: list[Path],
) -> dict[str, Any]:
    project = load_project(project_root)
    spec = project.spec(request["asset_id"])
    if not (1 <= request["candidates"] <= 8):
        raise HTTPException(400, "候选数必须在 1 到 8 之间")
    if not (1 <= request["min_valid"] <= 8):
        raise HTTPException(400, "有效候选目标必须在 1 到 8 之间")
    if not (1 <= request["rounds"] <= 6):
        raise HTTPException(400, "重试轮数必须在 1 到 6 之间")

    provider = build_provider(request["provider"], model=request.get("model") or None, palette=project.palette_colors)
    if provider.name == "moark" and not getattr(provider, "api_key", ""):
        raise HTTPException(400, "MOARK_API_KEY 未配置，请先在 tools/art-forge/.env 中填写")
    if provider.name == "fal-flux" and not getattr(provider, "api_key", ""):
        raise HTTPException(400, "FAL_KEY 未配置，请先在 tools/art-forge/.env 中填写")
    if provider.name == "replicate" and not getattr(provider, "token", ""):
        raise HTTPException(400, "REPLICATE_API_TOKEN 未配置，请先在 tools/art-forge/.env 中填写")
    if provider.name == "google" and not getattr(provider, "api_key", ""):
        raise HTTPException(400, "GEMINI_API_KEY 未配置，请先在 tools/art-forge/.env.local 中填写")
    if request.get("auto_install") and provider.name == "mock" and request.get("target") is None:
        raise HTTPException(400, "mock 是占位素材，自动安装时必须显式填写临时 target 目录")

    job_id = f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{spec.id}-web-{secrets.token_hex(3)}"
    job_dir = project.staging_dir / "jobs" / job_id
    job_dir.mkdir(parents=True, exist_ok=False)
    return _schedule_prepared_job(
        app,
        project_root,
        request,
        references=references,
        job_id=job_id,
        job_dir=job_dir,
    )

def _execute_job(project_root: str, job_id: str, params: dict[str, Any]) -> None:
    root = Path(project_root)
    project = load_project(root)
    job_dir = project.staging_dir / "jobs" / job_id
    try:
        current = read_json(job_dir / "job.json", {})
        current["status"] = "running"
        current["started_at"] = _now()
        write_json(job_dir / "job.json", current)
        run_pipeline(project, job_id=job_id, **params)
    except Exception as exc:  # noqa: BLE001 - surface worker failures in the local console
        current = read_json(job_dir / "job.json", {}) or {"id": job_id}
        current["status"] = "failed"
        current["error"] = f"{type(exc).__name__}: {exc}"
        current["finished_at"] = _now()
        write_json(job_dir / "job.json", current)
        JobTracer(job_dir, job_id).record(
            "job.error",
            "后台任务执行失败",
            status="error",
            request={"job_id": job_id},
            error=f"{type(exc).__name__}: {exc}",
        )


def _recover_interrupted_jobs(project_root: Path) -> None:
    """A local single-process server cannot resume an in-flight worker from a prior process."""
    project = load_project(project_root)
    for job in list_jobs(project):
        if job.get("status") not in ACTIVE_STATUSES:
            continue
        job_id = str(job.get("id") or "")
        job_dir = project.staging_dir / "jobs" / job_id
        job["status"] = "failed"
        job["error"] = "Web 服务上次停止时任务尚未完成，已标记为中断。请点击“再次生成”。"
        job["finished_at"] = _now()
        write_json(job_dir / "job.json", job)
        JobTracer(job_dir, job_id).record(
            "job.interrupted",
            "服务重启，任务已中断",
            status="error",
            request={"job_id": job_id},
            error=job["error"],
        )


def create_app(project_root: str | Path | None = None) -> FastAPI:
    root = load_project(project_root).root
    _recover_interrupted_jobs(root)
    executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="art-forge-web")

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        executor.shutdown(wait=False, cancel_futures=False)

    app = FastAPI(title="Lantern Tide Art Forge", version=__version__, lifespan=lifespan)
    app.state.project_root = root
    app.state.executor = executor
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    def project_or_500():
        try:
            return load_project(app.state.project_root)
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(500, f"项目配置加载失败: {exc}") from exc

    @app.get("/", include_in_schema=False)
    def index() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {"ok": True, "version": __version__, "local_only": True}

    @app.get("/api/meta")
    def meta() -> dict[str, Any]:
        project = project_or_500()
        raw_models = read_json(project.root / "configs" / "models.json", {"providers": []})
        providers = [_provider_status(item) for item in raw_models.get("providers", [])]
        llm = LLMClient(project)
        preferred = os.environ.get("ART_FORGE_PROVIDER", "moark").strip().lower()
        return {
            "version": __version__,
            "project_name": project.name,
            "project_root": str(project.root),
            "default_target": str(project.default_target),
            "preferred_provider": preferred,
            "providers": providers,
            "assets": [
                {
                    "id": spec.id,
                    "label": spec.label,
                    "role": spec.role,
                    "kind": spec.kind,
                    "category": category_id_for_spec(project, spec),
                    "custom": spec.id in project.custom_asset_ids,
                    "cell": [spec.width, spec.height],
                    "frames": spec.frames,
                    "max_colors": spec.max_colors,
                    "transparent": spec.transparent,
                    "animation": spec.animation,
                    "subject": spec.subject,
                }
                for spec in project.specs.values()
            ],
            "categories": [
                {
                    "id": category.id,
                    "label": category.label,
                    "description": category.description,
                    "prefix": category.prefix,
                    **{
                        key: value
                        for key, value in category.template.to_dict().items()
                        if key not in {"id", "label", "subject"}
                    },
                    "subject": category.template.subject,
                }
                for category in project.categories.values()
            ],
            "references": _discover_references(project.root),
            "llm": {
                "provider": llm.provider,
                "brief_model": llm.brief_model,
                "judge_model": llm.judge_model,
                "model": llm.judge_model,
                "base_url": llm.base_url,
                "configured": llm.configured,
                "summary": llm.config_summary,
            },
            "doctor": project_doctor(project),
        }

    @app.get("/api/jobs")
    def jobs() -> dict[str, Any]:
        project = project_or_500()
        items = [_decorate_job(job) for job in list_jobs(project)]
        items.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
        return {"jobs": items}

    @app.get("/api/jobs/{job_id}")
    def job_detail(job_id: str) -> dict[str, Any]:
        project = project_or_500()
        try:
            _, job = get_job(project, job_id)
        except FileNotFoundError as exc:
            raise HTTPException(404, str(exc)) from exc
        return _decorate_job(job)

    @app.get("/api/jobs/{job_id}/trace")
    def job_trace(job_id: str) -> dict[str, Any]:
        project = project_or_500()
        try:
            job_dir, job = get_job(project, job_id)
        except FileNotFoundError as exc:
            raise HTTPException(404, str(exc)) from exc
        return {"job_id": job_id, "status": job.get("status"), "events": read_trace(job_dir)}

    @app.post("/api/jobs", status_code=202)
    async def create_job(
        asset: str = Form(""),
        asset_mode: str = Form("preset"),
        asset_category: str = Form(""),
        asset_label: str = Form(""),
        asset_id_custom: str = Form(""),
        asset_overrides: str = Form("{}"),
        idea: str = Form(""),
        provider: str = Form("moark"),
        model: str = Form(""),
        candidates: int = Form(4),
        min_valid: int = Form(2),
        rounds: int = Form(3),
        use_llm: bool = Form(True),
        use_rembg: bool = Form(False),
        auto_install: bool = Form(False),
        target: str = Form(""),
        reference_ids: str = Form("[]"),
        uploads: list[UploadFile] | None = File(default=None),
    ) -> dict[str, Any]:
        project = project_or_500()
        overrides_data: dict[str, Any] = {}
        if asset_mode == "custom":
            try:
                parsed_overrides = json.loads(asset_overrides or "{}")
                if not isinstance(parsed_overrides, dict):
                    raise ValueError("asset_overrides 必须是 JSON 对象")
                spec = build_custom_asset(
                    project,
                    asset_category,
                    asset_id_custom,
                    asset_label,
                    parsed_overrides,
                )
                save_user_asset(project.root, spec)
            except ValueError as exc:
                raise HTTPException(400, str(exc)) from exc
            project = load_project(project.root)
            overrides_data = parsed_overrides
        else:
            try:
                spec = project.spec(asset)
            except KeyError as exc:
                raise HTTPException(400, str(exc)) from exc
            asset_category = category_id_for_spec(project, spec)
        try:
            ref_values = json.loads(reference_ids or "[]")
            if not isinstance(ref_values, list):
                raise ValueError("reference_ids 必须是数组")
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(400, f"reference_ids 无效: {exc}") from exc
        reference_paths: list[Path] = []
        for ref_id in ref_values:
            resolved = _reference_path(project.root, str(ref_id))
            if not resolved:
                raise HTTPException(400, f"未知参考图: {ref_id}")
            reference_paths.append(resolved)

        safe_uploads: list[tuple[UploadFile, str, bytes]] = []
        for upload in uploads or []:
            name = _safe_filename(upload.filename or "reference.png")
            if Path(name).suffix.lower() not in REFERENCE_SUFFIXES:
                raise HTTPException(400, f"参考图格式不支持: {upload.filename}")
            content = await upload.read()
            if len(content) > MAX_UPLOAD_BYTES:
                raise HTTPException(400, f"参考图超过 20MB: {upload.filename}")
            if not content:
                raise HTTPException(400, f"参考图为空: {upload.filename}")
            safe_uploads.append((upload, name, content))

        provider_obj = build_provider(provider, model=model or None, palette=project.palette_colors)
        if provider_obj.name == "moark" and not getattr(provider_obj, "api_key", ""):
            raise HTTPException(400, "MOARK_API_KEY 未配置，请先在 tools/art-forge/.env 中填写")
        if provider_obj.name == "fal-flux" and not getattr(provider_obj, "api_key", ""):
            raise HTTPException(400, "FAL_KEY 未配置，请先在 tools/art-forge/.env 中填写")
        if provider_obj.name == "replicate" and not getattr(provider_obj, "token", ""):
            raise HTTPException(400, "REPLICATE_API_TOKEN 未配置，请先在 tools/art-forge/.env 中填写")
        if provider_obj.name == "google" and not getattr(provider_obj, "api_key", ""):
            raise HTTPException(400, "GEMINI_API_KEY 未配置，请先在 tools/art-forge/.env.local 中填写")
        resolved_target = _resolve_target(project.root, target)
        if auto_install and provider_obj.name == "mock" and resolved_target is None:
            raise HTTPException(400, "mock 是占位素材，自动安装时必须显式填写临时 target 目录")

        job_id = f"{datetime.now().strftime('%Y%m%d-%H%M%S')}-{spec.id}-web-{secrets.token_hex(3)}"
        job_dir = project.staging_dir / "jobs" / job_id
        job_dir.mkdir(parents=True, exist_ok=False)
        upload_paths: list[Path] = []
        if safe_uploads:
            uploads_dir = job_dir / "references"
            uploads_dir.mkdir(parents=True, exist_ok=True)
            for upload, name, content in safe_uploads:
                destination = uploads_dir / name
                destination.write_bytes(content)
                upload_paths.append(destination)
                await upload.close()

        provider_model = getattr(provider_obj, "model", model or provider_obj.default_model)
        request = {
            "asset_id": spec.id,
            "asset_mode": "custom" if asset_mode == "custom" else "preset",
            "asset_category": asset_category,
            "asset_label": spec.label,
            "asset_id_custom": spec.id if asset_mode == "custom" else None,
            "asset_overrides": overrides_data,
            "idea": idea.strip(),
            "provider": provider_obj.name,
            "model": provider_model,
            "candidates": candidates,
            "min_valid": min_valid,
            "rounds": rounds,
            "use_llm": use_llm,
            "use_rembg": use_rembg,
            "auto_install": auto_install,
            "target": str(resolved_target) if resolved_target else None,
            "base_seed": None,
        }
        return _schedule_prepared_job(
            app,
            project.root,
            request,
            references=[*reference_paths, *upload_paths],
            job_id=job_id,
            job_dir=job_dir,
        )

    @app.post("/api/jobs/{job_id}/approve")
    def approve(job_id: str, body: ApproveRequest) -> dict[str, Any]:
        project = project_or_500()
        try:
            _, candidate = approve_candidate(project, job_id, body.candidate, allow_invalid=body.force)
            _, job = get_job(project, job_id)
        except (FileNotFoundError, ValueError, IndexError) as exc:
            raise HTTPException(400, str(exc)) from exc
        response = _decorate_job(job)
        response["approved_candidate"] = candidate["id"]
        response["manual_override"] = bool(job.get("manual_override"))
        return response

    @app.post("/api/jobs/{job_id}/install")
    def install(job_id: str, body: InstallRequest) -> dict[str, Any]:
        project = project_or_500()
        target = _resolve_target(project.root, body.target)
        try:
            record = install_job(project, job_id, target=target)
            _, job = get_job(project, job_id)
        except (FileNotFoundError, ValueError) as exc:
            raise HTTPException(400, str(exc)) from exc
        response = _decorate_job(job)
        response["installed"] = record
        return response

    @app.post("/api/jobs/{job_id}/rerun", status_code=202)
    def rerun(job_id: str) -> dict[str, Any]:
        project = project_or_500()
        try:
            _, old_job = get_job(project, job_id)
        except FileNotFoundError as exc:
            raise HTTPException(404, str(exc)) from exc
        request = dict(old_job.get("request") or {})
        request.update(
            {
                "asset_id": old_job["asset"]["id"],
                "idea": old_job.get("idea", ""),
                "candidates": request.get("candidates", 4),
                "min_valid": request.get("min_valid", 2),
                "rounds": request.get("rounds", 3),
                "use_llm": request.get("use_llm", True),
                "use_rembg": request.get("use_rembg", False),
                "auto_install": False,
                "target": request.get("target"),
                "base_seed": None,
            }
        )
        references = [Path(value) for value in old_job.get("references", []) if Path(value).is_file()]
        return _schedule_job(app, project.root, request, references=references)

    @app.post("/api/validate-pack")
    def validate_pack_endpoint(body: ValidateRequest) -> dict[str, Any]:
        project = project_or_500()
        pack_root = _resolve_target(project.root, body.root) or project.default_target
        return validate_pack(project, pack_root)

    @app.get("/api/jobs/{job_id}/file/{file_path:path}", include_in_schema=False)
    def job_file(job_id: str, file_path: str) -> FileResponse:
        project = project_or_500()
        job_dir = (project.staging_dir / "jobs" / job_id).resolve()
        requested = (job_dir / file_path).resolve()
        if not requested.is_relative_to(job_dir) or not requested.is_file():
            raise HTTPException(404, "文件不存在")
        if requested.suffix.lower() not in REFERENCE_SUFFIXES:
            raise HTTPException(404, "不允许访问该文件类型")
        media_type = mimetypes.guess_type(requested.name)[0] or "application/octet-stream"
        return FileResponse(requested, media_type=media_type)

    return app


def _schedule_prepared_job(
    app: FastAPI,
    project_root: Path,
    request: dict[str, Any],
    *,
    references: list[Path],
    job_id: str,
    job_dir: Path,
) -> dict[str, Any]:
    """Write the queued job record for an already-created job dir and submit it."""
    project = load_project(project_root)
    spec = project.spec(request["asset_id"])
    provider = build_provider(request["provider"], model=request.get("model") or None, palette=project.palette_colors)
    target = Path(request["target"]) if request.get("target") else None
    model = getattr(provider, "model", request.get("model") or provider.default_model)
    stored_request = {**request, "provider": provider.name, "model": model, "target": str(target) if target else None}
    job = {
        "schema_version": 1,
        "id": job_id,
        "created_at": _now(),
        "status": "queued",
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
        "idea": request["idea"],
        "references": [str(path) for path in references],
        "request": stored_request,
        "provider": {"name": provider.name, "model": model},
        "candidates": [],
        "valid_count": 0,
        "min_valid": request["min_valid"],
        "recommended": None,
        "selected": None,
        "warnings": [],
    }
    write_json(job_dir / "job.json", job)
    params = {
        "asset_id": spec.id,
        "idea": request["idea"],
        "references": references,
        "provider_name": provider.name,
        "model": model,
        "candidates_per_round": request["candidates"],
        "min_valid": request["min_valid"],
        "max_rounds": request["rounds"],
        "use_llm": request["use_llm"],
        "use_rembg": request["use_rembg"],
        "base_seed": request.get("base_seed"),
        "auto_install": request["auto_install"],
        "target": target,
        "extra_request": {
            key: request[key]
            for key in ("asset_mode", "asset_category", "asset_label", "asset_id_custom", "asset_overrides")
            if key in request
        },
    }
    app.state.executor.submit(_execute_job, str(project_root), job_id, params)
    return _decorate_job(job)


def run_web_server(
    project_root: str | Path | None = None,
    *,
    host: str = "127.0.0.1",
    port: int = 8765,
    open_browser: bool = True,
) -> None:
    if host not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("Art Forge Web 仅允许监听本机回环地址: 127.0.0.1 / localhost / ::1")
    import uvicorn

    root = load_project(project_root).root
    ensure_workspace(load_project(root))
    app = create_app(root)
    display_host = "[::1]" if host == "::1" else host
    url = f"http://{display_host}:{port}"
    if open_browser:
        timer = threading.Timer(0.9, lambda: webbrowser.open(url))
        timer.daemon = True
        timer.start()
    uvicorn.run(app, host=host, port=port, log_level="info")

