from __future__ import annotations

import base64
import os
import time
from pathlib import Path
from typing import Any

import httpx

from ..google_http import google_http_options, google_proxy_url
from ..google_params import normalize_image_size, normalize_thinking_level, resolve_aspect_ratio
from ..models import GenerationResult
from ..tracing import JobTracer
from .base import ImageProvider, ProviderError


KNOWN_GOOGLE_IMAGE_MODELS: list[dict[str, Any]] = [
    {
        "id": "gemini-nano-banana-3",
        "aliases": ["banana-3", "nano-banana-3", "gemini-image", "google-image"],
        "label": "Gemini Nano Banana 3",
        "recommended_for": "Google 原生图像生成与编辑；默认 2K 输出与 medium 思考档，适合角色和场景母图",
    },
    {
        "id": "gemini-nano-banana-2.1",
        "aliases": ["banana-2.1", "nano-banana-2.1"],
        "label": "Gemini Nano Banana 2.1",
        "recommended_for": "上一代 Nano Banana 图像模型，作为风格与成本备选",
    },
]


def resolve_google_image_model(value: str | None) -> str:
    candidate = (value or os.environ.get("GOOGLE_IMAGE_MODEL") or "gemini-nano-banana-3").strip()
    if candidate.lower().startswith("models/"):
        candidate = candidate[7:]
    lowered = candidate.lower()
    for item in KNOWN_GOOGLE_IMAGE_MODELS:
        model_id = str(item["id"])
        aliases = {model_id.lower(), *(str(alias).lower() for alias in item.get("aliases", []))}
        if lowered in aliases:
            return model_id
    return candidate


def _field(value: Any, key: str, default: Any = None) -> Any:
    if isinstance(value, dict):
        return value.get(key, default)
    return getattr(value, key, default)


def _jsonable(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if hasattr(value, "model_dump"):
        try:
            return _jsonable(value.model_dump(exclude_none=True))
        except TypeError:
            return _jsonable(value.model_dump())
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    return str(value)


def _decode_inline_image(value: Any) -> bytes | None:
    if isinstance(value, bytes):
        return value
    if not isinstance(value, str) or not value.strip():
        return None
    payload = value.strip()
    if payload.startswith("data:image/") and ";base64," in payload:
        payload = payload.split(";base64,", 1)[1]
    payload += "=" * (-len(payload) % 4)
    try:
        return base64.b64decode(payload)
    except (ValueError, TypeError):
        return None


def extract_google_interaction_image(interaction: Any) -> tuple[Any, str | None, str | None, list[str]]:
    """Return (image_data, image_uri, mime_type, text_parts) from an Interaction."""
    image_data: Any = None
    image_uri: str | None = None
    mime_type: str | None = None
    texts: list[str] = []
    for step in _field(interaction, "steps", []) or []:
        if str(_field(step, "type", "")) != "model_output":
            continue
        for part in _field(step, "content", []) or []:
            part_type = str(_field(part, "type", ""))
            if part_type == "text":
                text = _field(part, "text")
                if text:
                    texts.append(str(text))
            elif part_type == "image":
                data = _field(part, "data")
                if data and image_data is None:
                    image_data = data
                    mime_type = _field(part, "mime_type") or "image/png"
                uri = _field(part, "uri")
                if uri and image_uri is None:
                    image_uri = str(uri)
    if image_data is None:
        output_image = _field(interaction, "output_image")
        if output_image:
            data = _field(output_image, "data")
            if data:
                image_data = data
                mime_type = _field(output_image, "mime_type") or "image/png"
            uri = _field(output_image, "uri")
            if uri and image_uri is None:
                image_uri = str(uri)
    if not texts:
        output_text = _field(interaction, "output_text")
        if output_text:
            texts.append(str(output_text))
    return image_data, image_uri, mime_type, texts


class GoogleImageProvider(ImageProvider):
    """Google Gemini image generation through the google-genai Interactions API."""

    name = "google"
    default_model = "gemini-nano-banana-3"

    def __init__(self, model: str | None = None, *, client: Any | None = None) -> None:
        self.api_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        self.model = resolve_google_image_model(model)
        self.image_size = normalize_image_size(os.environ.get("GOOGLE_IMAGE_SIZE", "2K"), "2K")
        self.thinking_level = normalize_thinking_level(os.environ.get("GOOGLE_IMAGE_THINKING_LEVEL", "medium"), "medium")
        self.aspect_ratio = os.environ.get("GOOGLE_IMAGE_ASPECT_RATIO", "").strip() or None
        self.timeout = float(os.environ.get("GOOGLE_IMAGE_TIMEOUT_SECONDS", "240"))
        self._client_instance = client

    def _client(self) -> Any:
        if self._client_instance is not None:
            return self._client_instance
        if not self.api_key:
            raise ProviderError("GEMINI_API_KEY 未配置，请在 tools/art-forge/.env.local 中填写")
        try:
            from google import genai
        except ImportError as exc:  # pragma: no cover - dependency is pinned in requirements
            raise ProviderError("缺少 google-genai，请运行: pip install google-genai") from exc
        self._client_instance = genai.Client(api_key=self.api_key, http_options=google_http_options())
        return self._client_instance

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
        input_text = prompt.strip()
        if negative_prompt.strip():
            input_text = f"{input_text}\n\nAvoid: {negative_prompt.strip()}"
        aspect_ratio = resolve_aspect_ratio(self.aspect_ratio, width, height)
        image_config: dict[str, Any] = {"image_size": self.image_size, "aspect_ratio": aspect_ratio}
        generation_config: dict[str, Any] = {"image_config": image_config}
        if self.thinking_level:
            generation_config["thinking_level"] = self.thinking_level
        model_name = self.model if self.model.startswith("models/") else f"models/{self.model}"
        trace_body = {
            "model": model_name,
            "input": input_text,
            "generation_config": generation_config,
            "response_modalities": ["image", "text"],
        }
        started = time.monotonic()
        try:
            client = self._client()
            interaction = client.interactions.create(
                model=model_name,
                input=input_text,
                generation_config=generation_config,
                response_modalities=["image", "text"],
                timeout=self.timeout,
            )
        except Exception as exc:
            if tracer:
                tracer.record(
                    "image.submit",
                    "调用 Google Gemini 图像生成",
                    status="error",
                    request={"method": "SDK", "endpoint": "google-genai:interactions.create", "body": trace_body},
                    error=f"{type(exc).__name__}: {exc}",
                    duration_ms=(time.monotonic() - started) * 1000,
                    meta={"provider": self.name, "model": self.model},
                )
            raise ProviderError(f"Google 图像生成失败: {type(exc).__name__}: {exc}") from exc

        image_data, image_uri, mime_type, texts = extract_google_interaction_image(interaction)
        interaction_id = _field(interaction, "id")
        status = _field(interaction, "status")
        usage = _jsonable(_field(interaction, "usage"))
        if tracer:
            tracer.record(
                "image.submit",
                "调用 Google Gemini 图像生成",
                request={"method": "SDK", "endpoint": "google-genai:interactions.create", "body": trace_body},
                response={
                    "id": interaction_id,
                    "model": _field(interaction, "model") or self.model,
                    "status": status,
                    "usage": usage,
                    "text": "\n".join(texts)[:1200],
                    "images": [
                        {
                            "mime_type": mime_type,
                            "inline_base64_chars": len(str(image_data)) if image_data else 0,
                            "uri": bool(image_uri),
                        }
                    ] if image_data or image_uri else [],
                },
                duration_ms=(time.monotonic() - started) * 1000,
                meta={"provider": self.name, "model": self.model, "transport": "google-interactions"},
            )

        if not image_data and not image_uri:
            text_summary = " | ".join(texts)[:500]
            error = f"Google 响应中没有图片（status={status}）" + (f": {text_summary}" if text_summary else "")
            if tracer:
                tracer.record(
                    "image.result",
                    "解析 Google Gemini 输出失败",
                    status="error",
                    request={"model": self.model},
                    response={"id": interaction_id, "status": status, "usage": usage, "text": text_summary},
                    error=error,
                    meta={"provider": self.name, "model": self.model},
                )
            raise ProviderError(error)

        download_started = time.monotonic()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            if image_data:
                decoded = _decode_inline_image(image_data)
                if decoded is None:
                    raise ProviderError("Google 返回的图片 Base64 无法解码")
                output_path.write_bytes(decoded)
                source_type = "inline_base64"
                source_chars = len(str(image_data))
            else:
                if not image_uri:
                    raise ProviderError("Google 返回了空的图片引用")
                with httpx.Client(
                    timeout=min(90, self.timeout),
                    follow_redirects=True,
                    proxy=google_proxy_url(),
                ) as http:
                    download = http.get(image_uri)
                    download.raise_for_status()
                    output_path.write_bytes(download.content)
                source_type = "uri"
                source_chars = len(image_uri)
            if tracer:
                tracer.record(
                    "image.download",
                    "写入 Google Gemini 生成结果",
                    request={"source_type": source_type, "mime_type": mime_type, "chars": source_chars},
                    response={"path": str(output_path), "bytes": output_path.stat().st_size},
                    duration_ms=(time.monotonic() - download_started) * 1000,
                    meta={"provider": self.name, "model": self.model, "transport": "google-interactions"},
                )
        except Exception as exc:
            if tracer:
                tracer.record(
                    "image.download",
                    "写入 Google Gemini 生成结果失败",
                    status="error",
                    request={"model": self.model},
                    error=f"{type(exc).__name__}: {exc}",
                    duration_ms=(time.monotonic() - download_started) * 1000,
                    meta={"provider": self.name, "model": self.model},
                )
            if isinstance(exc, ProviderError):
                raise
            raise ProviderError(f"保存 Google 生成图片失败: {type(exc).__name__}: {exc}") from exc

        return GenerationResult(
            path=output_path,
            provider=self.name,
            model=self.model,
            seed=seed,
            request_id=str(interaction_id or f"google-{int(time.time() * 1000)}"),
            metadata={
                "status": status or "completed",
                "usage": usage,
                "image_size": self.image_size,
                "thinking_level": self.thinking_level,
                "aspect_ratio": aspect_ratio,
                "mime_type": mime_type,
                "prompt_chars": len(input_text),
                "transport": "google-interactions",
            },
        )
