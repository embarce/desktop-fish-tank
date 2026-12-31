from __future__ import annotations

import base64
import json
import os
import time
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import httpx

from ..models import GenerationResult
from ..tracing import JobTracer
from .base import ImageProvider, ProviderError


KNOWN_MODELS: list[dict[str, Any]] = [
    {
        "id": "flux-3-image-klein",
        "aliases": ["klein", "flux-klein", "flux3"],
        "label": "FLUX.3 Klein",
        "recommended_for": "通用角色与场景母图，提示词遵循与画面层次优先",
    },
    {
        "id": "minimax-h3-image",
        "aliases": ["minimax", "minimax-h3"],
        "label": "MiniMax H3 Image",
        "recommended_for": "更丰富的插画表现与氛围场景备选",
    },
    {
        "id": "qwen-image-2.1-viggle-turbo",
        "aliases": ["qwen", "qwen-turbo", "viggle"],
        "label": "Qwen Image 2.1 Viggle Turbo",
        "recommended_for": "中文概念理解与快速批量候选",
    },
    {
        "id": "flux-1-schnell",
        "aliases": ["schnell", "flux-schnell"],
        "label": "FLUX.1 Schnell",
        "recommended_for": "更快的批量试稿与结构迭代",
    },
    {
        "id": "LongCat-Image",
        "aliases": ["longcat"],
        "label": "LongCat Image",
        "recommended_for": "作为风格差异较大的备选模型",
    },
    {
        "id": "FLUX.2-klein-9B",
        "aliases": ["flux2-9b", "flux-2-klein-9b", "flux2-klein-9b"],
        "label": "FLUX.2 Klein 9B",
        "recommended_for": "FLUX.2 高质量轻量档，适合角色与道具试稿；同步直出，约 ¥0.005/张",
        "transport": "sync",
    },
    {
        "id": "z-image-turbo",
        "aliases": ["zimage", "z-image", "zimage-turbo"],
        "label": "Z-Image Turbo",
        "recommended_for": "高速轻量蒸馏模型，适合快速探索构图与风格；同步直出，约 ¥0.05/张",
        "transport": "sync",
    },
    {
        "id": "wan2.7-image",
        "aliases": ["wan", "wan-image", "wan2.7", "wan27"],
        "label": "Wan 2.7 Image",
        "recommended_for": "万相插画路线，主体一致性与复杂指令较强；同步直出，约 ¥0.2/张",
        "transport": "sync",
    },
    {
        "id": "qwen-image-2.0-pro",
        "aliases": ["qwen-pro", "qwen-image-pro", "qwen-2.0-pro", "qwen20-pro"],
        "label": "Qwen Image 2.0 Pro",
        "recommended_for": "Qwen 满血旗舰，复杂中文概念与场景细节优先；同步直出，约 ¥0.5/张",
        "transport": "sync",
    },
]


def resolve_moark_model(value: str | None) -> str:
    candidate = (value or os.environ.get("MOARK_MODEL") or "flux-3-image-klein").strip()
    lowered = candidate.lower()
    for item in KNOWN_MODELS:
        model_id = str(item["id"])
        aliases = {model_id.lower(), *(str(alias).lower() for alias in item.get("aliases", []))}
        if lowered in aliases:
            return model_id
    # Unknown values are passed through so newer Moark models remain usable without a code change.
    return candidate


def model_transport(model: str) -> str:
    """Return 'sync' for models only exposed on /images/generations, else 'async'."""
    lowered = model.strip().lower()
    for item in KNOWN_MODELS:
        if str(item["id"]).lower() == lowered:
            return str(item.get("transport", "async"))
    return "async"


# Moark's provider-side TextToImageAsyncRequestIODescriptor rejects the
# optional n/user fields for several models (observed on MiniMax H3 and Qwen
# Image 2.1), even though the public OpenAPI lists them. Every listed model has
# an official 1024x1024 tier, so we submit only the three core fields:
# model, prompt and size. Response format falls back to the documented URL default.
MOARK_REQUEST_SIZE = "1024x1024"


def model_request_size(width: int, height: int) -> str:
    """Return the universally supported Moark request size."""
    return MOARK_REQUEST_SIZE


def fit_moark_prompt(prompt: str, negative_prompt: str, limit: int = 2000) -> str:
    """Compose the single prompt field accepted by Moark and enforce its 2,000-char limit."""
    prompt = prompt.strip()
    negative_prompt = negative_prompt.strip()
    if not negative_prompt:
        return prompt[:limit]
    marker = "\nAvoid strictly: "
    available = limit - len(prompt) - len(marker)
    if available >= 48:
        clipped = negative_prompt[:available]
        if len(clipped) < len(negative_prompt) and " " in clipped:
            clipped = clipped.rsplit(" ", 1)[0].rstrip(",; ")
        return f"{prompt}{marker}{clipped}"[:limit]
    # Fall back to a short fixed tail before ever cutting into the semantic prompt.
    compact = "3D, photorealistic, blur, glow, gradient, AA, text, UI, watermark, extra limbs, existing IP"
    return f"{prompt}\nAvoid: {compact}"[:limit]


def _decode_base64(value: str) -> bytes:
    payload = value.strip()
    payload += "=" * (-len(payload) % 4)
    return base64.b64decode(payload)


def _decode_data_url(value: str) -> bytes | None:
    if value.startswith("data:image/") and ";base64," in value:
        try:
            return _decode_base64(value.split(";base64,", 1)[1])
        except (ValueError, TypeError):
            return None
    return None


def extract_moark_image_source(value: Any) -> tuple[str, str] | None:
    """Return ("url"|"b64", value) from the common Moark/OpenAI image output shapes."""
    if value is None:
        return None
    if isinstance(value, str):
        decoded = _decode_data_url(value)
        if decoded is not None:
            return ("b64_data_url", value)
        stripped = value.strip()
        if stripped.startswith(("{", "[")):
            try:
                return extract_moark_image_source(json.loads(stripped))
            except json.JSONDecodeError:
                pass
        if value.startswith(("http://", "https://")):
            return ("url", value)
        return None
    if isinstance(value, list):
        for item in value:
            found = extract_moark_image_source(item)
            if found:
                return found
        return None
    if isinstance(value, dict):
        if isinstance(value.get("b64_json"), str) and value["b64_json"]:
            return ("b64", str(value["b64_json"]))
        if isinstance(value.get("data"), str) and ";base64," in str(value["data"]):
            return ("b64_data_url", str(value["data"]))
        for key in ("data", "images", "image", "image_url", "output", "result", "results"):
            if key in value:
                found = extract_moark_image_source(value[key])
                if found:
                    return found
        for key in ("url", "uri", "image_url", "file_url", "download_url", "output_url"):
            candidate = value.get(key)
            if isinstance(candidate, str) and candidate:
                return extract_moark_image_source(candidate)
    return None


def _describe_output_shape(value: Any) -> str:
    if isinstance(value, dict):
        return f"dict(keys={sorted(str(key) for key in value.keys())})"
    if isinstance(value, list):
        first = _describe_output_shape(value[0]) if value else "empty"
        return f"list(length={len(value)}, first={first})"
    return type(value).__name__


def _moark_error_message(payload: Any) -> str:
    if isinstance(payload, dict):
        error = payload.get("error")
        if isinstance(error, dict):
            return str(error.get("message") or json.dumps(error, ensure_ascii=False)[:500])
        if error:
            return str(error)
        output = payload.get("output")
        if isinstance(output, dict) and isinstance(output.get("error"), dict):
            nested = output["error"]
            return str(nested.get("message") or json.dumps(nested, ensure_ascii=False)[:500])
    return str(payload)[:500]


class MoarkProvider(ImageProvider):
    """Moark image generation provider supporting async tasks and sync-only models."""

    name = "moark"
    default_model = "flux-3-image-klein"

    def __init__(
        self,
        model: str | None = None,
        *,
        transport: httpx.BaseTransport | None = None,
        poll_interval: float | None = None,
    ) -> None:
        self.api_key = os.environ.get("MOARK_API_KEY", "").strip()
        self.base_url = os.environ.get("MOARK_BASE_URL", "https://api.moark.com/v1").rstrip("/")
        self.model = resolve_moark_model(model)
        self.timeout = float(os.environ.get("MOARK_TIMEOUT_SECONDS", "240"))
        self.poll_interval = float(
            poll_interval
            if poll_interval is not None
            else os.environ.get("MOARK_POLL_INTERVAL_SECONDS", "1.5")
        )
        self.transport = transport

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise ProviderError("MOARK_API_KEY 未配置")
        return {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}

    def _client(self, timeout: float | None = None) -> httpx.Client:
        request_timeout = min(90, self.timeout) if timeout is None else timeout
        return httpx.Client(
            timeout=request_timeout,
            transport=self.transport,
            follow_redirects=True,
        )

    def _absolute_url(self, value: str) -> str:
        if value.startswith(("http://", "https://")):
            return value
        if value.startswith("/v1/"):
            origin = self.base_url.rsplit("/v1", 1)[0]
            return f"{origin}{value}"
        return urljoin(f"{self.base_url}/", value.lstrip("/"))

    def _write_source(self, client: httpx.Client, output_path: Path, kind: str, value: str) -> None:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        if kind == "b64":
            output_path.write_bytes(_decode_base64(value))
            return
        if kind == "b64_data_url":
            decoded = _decode_data_url(value)
            if decoded is None:
                raise ProviderError("Moark 返回了无效的 data URL")
            output_path.write_bytes(decoded)
            return
        download = client.get(value)
        download.raise_for_status()
        output_path.write_bytes(download.content)

    def _generate_sync(
        self,
        *,
        body: dict[str, Any],
        output_path: Path,
        headers: dict[str, str],
        seed: int,
        tracer: JobTracer | None,
    ) -> GenerationResult:
        endpoint = f"{self.base_url}/images/generations"
        started = time.monotonic()
        recorded_submit = False
        with self._client(timeout=self.timeout) as client:
            try:
                response = client.post(endpoint, headers=headers, json=body)
                try:
                    payload: Any = response.json()
                except Exception:  # noqa: BLE001
                    payload = response.text[:4000]
                if tracer:
                    tracer.record(
                        "image.submit",
                        "调用 Moark 同步图像生成",
                        status="success" if response.is_success else "error",
                        request={"method": "POST", "endpoint": endpoint, "headers": headers, "body": body},
                        response={"status_code": response.status_code, "body": payload},
                        duration_ms=(time.monotonic() - started) * 1000,
                        meta={"provider": self.name, "model": self.model, "transport": "sync"},
                    )
                    recorded_submit = True
                if not response.is_success:
                    raise ProviderError(
                        f"Moark 同步生成失败（HTTP {response.status_code}）: {_moark_error_message(payload)}"
                    )
            except ProviderError:
                raise
            except Exception as exc:
                if tracer and not recorded_submit:
                    tracer.record(
                        "image.submit",
                        "调用 Moark 同步图像生成",
                        status="error",
                        request={"method": "POST", "endpoint": endpoint, "headers": headers, "body": body},
                        error=f"{type(exc).__name__}: {exc}",
                        duration_ms=(time.monotonic() - started) * 1000,
                        meta={"provider": self.name, "model": self.model, "transport": "sync"},
                    )
                raise ProviderError(f"Moark 同步生成请求失败: {type(exc).__name__}: {exc}") from exc

            source = extract_moark_image_source(payload)
            if not source:
                if tracer:
                    tracer.record(
                        "image.result",
                        "解析 Moark 同步输出失败",
                        status="error",
                        request={"method": "POST", "endpoint": endpoint},
                        response=payload,
                        error=f"无法识别的响应结构: {_describe_output_shape(payload)}",
                        meta={"model": self.model, "transport": "sync"},
                    )
                raise ProviderError(
                    f"Moark 同步响应中没有可识别的图片: {_describe_output_shape(payload)}"
                )
            kind, value = source
            download_started = time.monotonic()
            try:
                self._write_source(client, output_path, kind, value)
                if tracer:
                    tracer.record(
                        "image.download",
                        "下载 Moark 生成结果",
                        request={"source_type": kind, "source": value},
                        response={
                            "path": str(output_path),
                            "bytes": output_path.stat().st_size if output_path.exists() else 0,
                        },
                        duration_ms=(time.monotonic() - download_started) * 1000,
                        meta={"model": self.model, "transport": "sync"},
                    )
            except Exception as exc:
                if tracer:
                    tracer.record(
                        "image.download",
                        "下载 Moark 生成结果失败",
                        status="error",
                        request={"source_type": kind, "source": value},
                        error=f"{type(exc).__name__}: {exc}",
                        duration_ms=(time.monotonic() - download_started) * 1000,
                        meta={"model": self.model, "transport": "sync"},
                    )
                raise

        created_at = payload.get("created") if isinstance(payload, dict) else None
        response_id = payload.get("id") if isinstance(payload, dict) else None
        request_id = str(response_id or f"sync-{created_at or int(time.time() * 1000)}")
        return GenerationResult(
            path=output_path,
            provider=self.name,
            model=self.model,
            seed=seed,
            request_id=request_id,
            metadata={
                "status": "success",
                "created_at": created_at,
                "prompt_chars": len(body["prompt"]),
                "requested_size": body["size"],
                "transport": "sync",
            },
        )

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
        headers = self._headers()
        body = {
            "model": self.model,
            "prompt": fit_moark_prompt(prompt, negative_prompt),
            "size": model_request_size(width, height),
        }
        if model_transport(self.model) == "sync":
            return self._generate_sync(
                body=body,
                output_path=output_path,
                headers=headers,
                seed=seed,
                tracer=tracer,
            )
        deadline = time.monotonic() + self.timeout
        with self._client() as client:
            submit_url = f"{self.base_url}/async/images/generations"
            submit_started = time.monotonic()
            try:
                submit_resp = client.post(submit_url, headers=headers, json=body)
                try:
                    submit_body: Any = submit_resp.json()
                except Exception:  # noqa: BLE001
                    submit_body = submit_resp.text[:4000]
                if tracer:
                    tracer.record(
                        "image.submit",
                        "提交 Moark 图像生成任务",
                        status="success" if submit_resp.is_success else "error",
                        request={"method": "POST", "endpoint": submit_url, "headers": headers, "body": body},
                        response={"status_code": submit_resp.status_code, "body": submit_body},
                        duration_ms=(time.monotonic() - submit_started) * 1000,
                        meta={"provider": self.name, "model": self.model},
                    )
                submit_resp.raise_for_status()
                task = submit_resp.json()
            except Exception as exc:
                if tracer and "submit_resp" not in locals():
                    tracer.record(
                        "image.submit",
                        "提交 Moark 图像生成任务",
                        status="error",
                        request={"method": "POST", "endpoint": submit_url, "headers": headers, "body": body},
                        error=f"{type(exc).__name__}: {exc}",
                        duration_ms=(time.monotonic() - submit_started) * 1000,
                    )
                raise
            task_id = task.get("task_id") or task.get("id")
            if not task_id:
                raise ProviderError(f"Moark 提交响应缺少 task_id: {task}")
            get_url = self._absolute_url(
                str((task.get("urls") or {}).get("get") or f"/task/{task_id}")
            )
            status = str(task.get("status", "waiting")).lower()
            polls = 0
            last_polled_status: str | None = None
            while status in {"waiting", "in_progress", "queued", "pending", "running"}:
                if time.monotonic() >= deadline:
                    if tracer:
                        tracer.record(
                            "image.poll",
                            "Moark 任务轮询超时",
                            status="error",
                            request={"method": "GET", "endpoint": get_url, "headers": headers},
                            error=f"轮询 {polls} 次后超过 {self.timeout:.0f}s",
                            meta={"task_id": task_id, "polls": polls},
                        )
                    raise ProviderError(f"Moark 任务 {task_id} 轮询超时（{self.timeout:.0f}s）")
                if self.poll_interval > 0:
                    time.sleep(self.poll_interval)
                polls += 1
                poll_started = time.monotonic()
                poll = client.get(get_url, headers=headers)
                try:
                    poll_body: Any = poll.json()
                except Exception:  # noqa: BLE001
                    poll_body = poll.text[:4000]
                new_status = str(poll_body.get("status", "")) if isinstance(poll_body, dict) else ""
                if tracer and (new_status != last_polled_status or not poll.is_success):
                    tracer.record(
                        "image.poll",
                        f"轮询 Moark 任务 · {new_status or poll.status_code}",
                        status="success" if poll.is_success else "error",
                        request={"method": "GET", "endpoint": get_url, "headers": headers},
                        response={"status_code": poll.status_code, "body": poll_body},
                        duration_ms=(time.monotonic() - poll_started) * 1000,
                        meta={"task_id": task_id, "polls": polls},
                    )
                last_polled_status = new_status
                poll.raise_for_status()
                task = poll.json()
                status = str(task.get("status", "")).lower()
            if status != "success":
                if tracer:
                    tracer.record(
                        "image.poll",
                        "Moark 任务结束但未成功",
                        status="error",
                        request={"method": "GET", "endpoint": get_url, "headers": headers},
                        response=task,
                        error=f"status={status}",
                        meta={"task_id": task_id, "polls": polls},
                    )
                raise ProviderError(f"Moark 任务 {task_id} 未成功: status={status} {task}")

            output: Any = task.get("output")
            if output is None:
                result_url = f"{self.base_url}/task/{task_id}/get"
                result_started = time.monotonic()
                result = client.get(result_url, headers=headers)
                result_body: Any
                try:
                    result_body = result.json()
                except Exception:  # noqa: BLE001
                    result_body = result.text[:4000]
                if tracer:
                    tracer.record(
                        "image.result",
                        "获取 Moark 任务结果",
                        status="success" if result.is_success else "error",
                        request={"method": "GET", "endpoint": result_url, "headers": headers},
                        response={"status_code": result.status_code, "body": result_body},
                        duration_ms=(time.monotonic() - result_started) * 1000,
                        meta={"task_id": task_id},
                    )
                result.raise_for_status()
                output = result.json()
            source = extract_moark_image_source(output)
            if not source:
                if tracer:
                    tracer.record(
                        "image.result",
                        "解析 Moark 输出失败",
                        status="error",
                        request={"task_id": task_id},
                        response=output,
                        error=f"无法识别的 output 结构: {_describe_output_shape(output)}",
                    )
                raise ProviderError(
                    f"Moark 任务 {task_id} 的 output 中没有可识别的图片字段: {_describe_output_shape(output)}"
                )
            kind, value = source
            download_started = time.monotonic()
            try:
                self._write_source(client, output_path, kind, value)
                if tracer:
                    tracer.record(
                        "image.download",
                        "下载 Moark 生成结果",
                        request={"source_type": kind, "source": value},
                        response={"path": str(output_path), "bytes": output_path.stat().st_size if output_path.exists() else 0},
                        duration_ms=(time.monotonic() - download_started) * 1000,
                        meta={"task_id": task_id},
                    )
            except Exception as exc:
                if tracer:
                    tracer.record(
                        "image.download",
                        "下载 Moark 生成结果失败",
                        status="error",
                        request={"source_type": kind, "source": value},
                        error=f"{type(exc).__name__}: {exc}",
                        duration_ms=(time.monotonic() - download_started) * 1000,
                        meta={"task_id": task_id},
                    )
                raise
        return GenerationResult(
            path=output_path,
            provider=self.name,
            model=self.model,
            seed=seed,
            request_id=str(task_id),
            metadata={
                "status": status,
                "price": task.get("price"),
                "currency": task.get("currency"),
                "created_at": task.get("created_at"),
                "completed_at": task.get("completed_at"),
                "prompt_chars": len(body["prompt"]),
                "requested_size": body["size"],
                "transport": "async",
            },
        )

