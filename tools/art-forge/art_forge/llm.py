from __future__ import annotations

import base64
import json
import mimetypes
import os
import re
import time
from pathlib import Path
from typing import Any

import httpx

from .google_http import google_http_options
from .google_params import normalize_thinking_level
from .models import AssetBrief, AssetSpec, ProjectConfig
from .prompts import build_brief_system_prompt, build_judge_prompt, build_fallback_brief
from .tracing import JobTracer


def _extract_json(text: str) -> dict[str, Any]:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        value = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("LLM 没有返回 JSON 对象")
        value = json.loads(cleaned[start : end + 1])
    if not isinstance(value, dict):
        raise ValueError("LLM 返回的 JSON 顶层必须是对象")
    return value


def _find_json_objects(text: str) -> list[dict[str, Any]]:
    """Find complete JSON objects inside mixed model text or reasoning_content."""
    found: list[dict[str, Any]] = []
    if not text:
        return found
    index = 0
    length = len(text)
    while index < length:
        start = text.find("{", index)
        if start < 0:
            break
        depth = 0
        in_string = False
        escaped = False
        end = -1
        for cursor in range(start, length):
            char = text[cursor]
            if in_string:
                if escaped:
                    escaped = False
                elif char == "\\":
                    escaped = True
                elif char == '"':
                    in_string = False
                continue
            if char == '"':
                in_string = True
            elif char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    end = cursor
                    break
        if end >= 0:
            try:
                value = json.loads(text[start : end + 1])
                if isinstance(value, dict):
                    found.append(value)
            except json.JSONDecodeError:
                pass
            index = end + 1
        else:
            index = start + 1
    return found


def _recover_json_text(content: str, reasoning: str) -> str | None:
    for source in (content, reasoning):
        objects = _find_json_objects(source)
        if objects:
            return json.dumps(objects[-1], ensure_ascii=False)
    return None


def _as_string_list(value: Any, fallback: list[str]) -> list[str]:
    if isinstance(value, str):
        parts = [part.strip() for part in re.split(r"[\n；;]+", value) if part.strip()]
        return parts or fallback
    if isinstance(value, list):
        parts = [str(item).strip() for item in value if str(item).strip()]
        return parts or fallback
    return fallback


MOARK_LLM_KNOWN_MODELS: list[dict[str, Any]] = [
    {
        "id": "qwen3-vl-plus",
        "aliases": ["qwen-vl", "qwen3-vl"],
        "label": "Qwen3 VL Plus",
        "recommended_for": "默认视觉模型：参考图分析、提示词编写与候选审稿",
    },
    {
        "id": "Qwen3-VL-32B-Thinking",
        "aliases": ["qwen3-vl-32b", "qwen-vl-thinking"],
        "label": "Qwen3 VL 32B Thinking",
        "recommended_for": "更细致的视觉推理，但耗时更高",
    },
    {
        "id": "Qwen2.5-VL-7B-Instruct",
        "aliases": ["qwen2.5-vl", "qwen-vl-7b"],
        "label": "Qwen2.5 VL 7B Instruct",
        "recommended_for": "轻量快速的视觉审稿备选",
    },
    {
        "id": "ERNIE-4.5-Turbo-VL",
        "aliases": ["ernie-vl", "ernie-4.5-vl"],
        "label": "ERNIE 4.5 Turbo VL",
        "recommended_for": "中文理解与视觉分析的差异模型",
    },
    {
        "id": "DeepSeek-V4.1-Flash-1214",
        "aliases": ["deepseek-flash", "deepseek-v4.1-flash"],
        "label": "DeepSeek V4.1 Flash",
        "recommended_for": "思考型模型，建议用于 Brief 生成并配置充足输出预算",
    },
]


def resolve_moark_llm_model(value: str | None = None) -> str:
    candidate = (value or os.environ.get("MOARK_LLM_MODEL") or "qwen3-vl-plus").strip()
    lowered = candidate.lower()
    for item in MOARK_LLM_KNOWN_MODELS:
        model_id = str(item["id"])
        aliases = {model_id.lower(), *(str(alias).lower() for alias in item.get("aliases", []))}
        if lowered in aliases:
            return model_id
    return candidate


GOOGLE_LLM_KNOWN_MODELS: list[dict[str, Any]] = [
    {
        "id": "gemini-4-hydrogen",
        "aliases": ["hydrogen", "gemini-4"],
        "label": "Gemini 4 Hydrogen",
        "recommended_for": "默认：强推理与视觉理解，适合 Brief 生成与自动审稿",
    },
    {
        "id": "gemini-3.1-pro-preview",
        "aliases": ["gemini-3.1-pro"],
        "label": "Gemini 3.1 Pro Preview",
        "recommended_for": "高质量多模态备选",
    },
    {
        "id": "gemini-2.5-flash",
        "aliases": ["gemini-flash"],
        "label": "Gemini 2.5 Flash",
        "recommended_for": "快速、低成本视觉审稿与 Brief 备选",
    },
]


def resolve_google_llm_model(value: str | None = None) -> str:
    candidate = (
        value
        or os.environ.get("GOOGLE_LLM_MODEL")
        or os.environ.get("GEMINI_LLM_MODEL")
        or "gemini-4-hydrogen"
    ).strip()
    if candidate.lower().startswith("models/"):
        candidate = candidate[7:]
    lowered = candidate.lower()
    for item in GOOGLE_LLM_KNOWN_MODELS:
        model_id = str(item["id"])
        aliases = {model_id.lower(), *(str(alias).lower() for alias in item.get("aliases", []))}
        if lowered in aliases:
            return model_id
    return candidate


def _field(value: Any, key: str, default: Any = None) -> Any:
    if isinstance(value, dict):
        return value.get(key, default)
    return getattr(value, key, default)


def _google_jsonable(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if hasattr(value, "model_dump"):
        try:
            return _google_jsonable(value.model_dump(exclude_none=True))
        except TypeError:
            return _google_jsonable(value.model_dump())
    if isinstance(value, dict):
        return {str(key): _google_jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_google_jsonable(item) for item in value]
    return str(value)


def _google_error_code(exc: Exception) -> int | None:
    for attr in ("code", "status_code", "status"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
        if isinstance(value, str) and value.isdigit():
            return int(value)
    return None


def _google_input_from_messages(messages: list[dict[str, Any]]) -> tuple[str | None, Any, Any]:
    system_parts: list[str] = []
    inputs: list[dict[str, Any]] = []
    trace_inputs: list[dict[str, Any]] = []
    for message in messages:
        role = str(message.get("role") or "user")
        content = message.get("content")
        if role == "system":
            if isinstance(content, str):
                system_parts.append(content)
            elif isinstance(content, list):
                for part in content:
                    if isinstance(part, dict) and part.get("type") == "text":
                        system_parts.append(str(part.get("text") or ""))
            continue
        parts = content if isinstance(content, list) else [{"type": "text", "text": str(content or "")}]
        for part in parts:
            if not isinstance(part, dict):
                continue
            part_type = part.get("type")
            if part_type == "text":
                text = str(part.get("text") or "")
                inputs.append({"type": "text", "text": text})
                trace_inputs.append({"type": "text", "text": text})
            elif part_type == "image_url":
                url = str((part.get("image_url") or {}).get("url") or "")
                match = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", url, flags=re.DOTALL)
                if match:
                    mime_type, payload = match.group(1), match.group(2)
                    inputs.append({"type": "image", "mime_type": mime_type, "data": payload})
                    trace_inputs.append({
                        "type": "image",
                        "mime_type": mime_type,
                        "data": f"data:{mime_type};base64,<omitted {len(payload)} chars>",
                    })
                elif url:
                    inputs.append({"type": "image", "uri": url})
                    trace_inputs.append({"type": "image", "uri": url})
    system_instruction = "\n\n".join(part for part in system_parts if part.strip()) or None
    return system_instruction, (inputs or ""), (trace_inputs or "")


def _google_interaction_text(interaction: Any) -> str:
    output_text = _field(interaction, "output_text")
    if output_text and str(output_text).strip():
        return str(output_text).strip()
    texts: list[str] = []
    for step in _field(interaction, "steps", []) or []:
        if str(_field(step, "type", "")) != "model_output":
            continue
        for part in _field(step, "content", []) or []:
            if str(_field(part, "type", "")) == "text":
                text = _field(part, "text")
                if text:
                    texts.append(str(text))
    return "\n".join(texts).strip()


def _image_part(path: Path) -> dict[str, Any]:
    mime = mimetypes.guess_type(path.name)[0] or "image/png"
    if path.suffix.lower() == ".webp":
        mime = "image/webp"
    payload = base64.b64encode(path.read_bytes()).decode("ascii")
    return {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{payload}", "detail": "high"}}


class LLMClient:
    """OpenAI-compatible vision chat client used for briefing and automatic art review."""

    def __init__(
        self,
        project: ProjectConfig,
        *,
        transport: httpx.BaseTransport | None = None,
        tracer: JobTracer | None = None,
        google_client: Any | None = None,
    ) -> None:
        self.project = project
        self.transport = transport
        self.tracer = tracer
        self.google_client = google_client
        requested_provider = (
            os.environ.get("ART_FORGE_LLM_PROVIDER")
            or os.environ.get("LLM_PROVIDER")
            or ""
        ).strip().lower()
        moark_key = os.environ.get("MOARK_API_KEY", "").strip()
        openai_key = os.environ.get("LLM_API_KEY", "").strip()
        google_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        if requested_provider in {"moark", "moark-llm", "gitee-ai"}:
            self.provider = "moark"
        elif requested_provider in {"openai", "openai-compatible", "compatible", "generic"}:
            self.provider = "openai-compatible"
        elif requested_provider in {"google", "gemini", "google-genai", "google-ai"}:
            self.provider = "google"
        elif not requested_provider and not moark_key and openai_key:
            self.provider = "openai-compatible"
        elif not requested_provider and not moark_key and google_key:
            self.provider = "google"
        else:
            self.provider = "moark"

        self.brief_thinking_level: str | None = None
        self.judge_thinking_level: str | None = None
        if self.provider == "google":
            self.base_url = os.environ.get("GOOGLE_LLM_BASE_URL", "https://generativelanguage.googleapis.com").rstrip("/")
            self.api_key = google_key
            legacy_model = os.environ.get("GOOGLE_LLM_MODEL") or os.environ.get("GEMINI_LLM_MODEL")
            self.brief_model = resolve_google_llm_model(
                os.environ.get("GOOGLE_LLM_BRIEF_MODEL")
                or os.environ.get("GEMINI_LLM_BRIEF_MODEL")
                or legacy_model
                or "gemini-4-hydrogen"
            )
            self.judge_model = resolve_google_llm_model(
                os.environ.get("GOOGLE_LLM_JUDGE_MODEL")
                or os.environ.get("GEMINI_LLM_JUDGE_MODEL")
                or legacy_model
                or "gemini-4-hydrogen"
            )
            self.timeout = float(os.environ.get("GOOGLE_LLM_TIMEOUT_SECONDS", os.environ.get("LLM_TIMEOUT_SECONDS", "240")))
            self.brief_thinking_level = normalize_thinking_level(
                os.environ.get("GOOGLE_LLM_BRIEF_THINKING_LEVEL", "high"),
                "high",
            )
            self.judge_thinking_level = normalize_thinking_level(
                os.environ.get("GOOGLE_LLM_JUDGE_THINKING_LEVEL", "medium"),
                "medium",
            )
        elif self.provider == "moark":
            self.base_url = os.environ.get(
                "MOARK_LLM_BASE_URL",
                os.environ.get("MOARK_BASE_URL", "https://api.moark.com/v1"),
            ).rstrip("/")
            self.api_key = moark_key
            legacy_model = os.environ.get("MOARK_LLM_MODEL")
            self.brief_model = resolve_moark_llm_model(
                os.environ.get("MOARK_LLM_BRIEF_MODEL") or legacy_model or "qwen3-vl-plus"
            )
            self.judge_model = resolve_moark_llm_model(
                os.environ.get("MOARK_LLM_JUDGE_MODEL") or legacy_model or "qwen3-vl-plus"
            )
            self.timeout = float(os.environ.get("MOARK_LLM_TIMEOUT_SECONDS", os.environ.get("LLM_TIMEOUT_SECONDS", "90")))
        else:
            self.base_url = os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
            self.api_key = openai_key
            legacy_model = os.environ.get("LLM_MODEL")
            self.brief_model = (os.environ.get("LLM_BRIEF_MODEL") or legacy_model or "gpt-4.1-mini").strip()
            self.judge_model = (os.environ.get("LLM_JUDGE_MODEL") or legacy_model or "gpt-4.1-mini").strip()
            self.timeout = float(os.environ.get("LLM_TIMEOUT_SECONDS", "90"))
        # Backward-compatible alias used by older callers and diagnostics.
        self.model = self.brief_model
        # Reasoning-capable models may spend most of the completion budget in
        # reasoning_content before emitting the final JSON. These are upper
        # bounds; ordinary models still generate only what they need.
        if self.provider == "google":
            self.brief_max_tokens = int(os.environ.get("GOOGLE_LLM_BRIEF_MAX_TOKENS", "65536"))
            self.judge_max_tokens = int(os.environ.get("GOOGLE_LLM_JUDGE_MAX_TOKENS", "16384"))
        else:
            self.brief_max_tokens = int(os.environ.get("LLM_BRIEF_MAX_TOKENS", "3200"))
            self.judge_max_tokens = int(os.environ.get("LLM_JUDGE_MAX_TOKENS", "2400"))

    @property
    def configured(self) -> bool:
        local = any(host in self.base_url for host in ("localhost", "127.0.0.1", "0.0.0.0"))
        return bool(self.brief_model and self.judge_model and (self.api_key or local))

    @property
    def config_summary(self) -> str:
        return f"{self.provider}:brief={self.brief_model}, judge={self.judge_model} @ {self.base_url}"

    def _chat(
        self,
        messages: list[dict[str, Any]],
        max_tokens: int = 1800,
        *,
        model: str | None = None,
        trace_label: str = "LLM 对话请求",
        thinking_level: str | None = None,
    ) -> str:
        selected_model = model or self.brief_model
        if not self.configured:
            if self.tracer:
                self.tracer.record(
                    "llm.request",
                    trace_label,
                    status="error",
                    request={"provider": self.provider, "model": selected_model, "endpoint": f"{self.base_url}/chat/completions"},
                    error="LLM 未配置",
                )
            if self.provider == "moark":
                raise RuntimeError("Moark LLM 未配置：需要 MOARK_API_KEY")
            if self.provider == "google":
                raise RuntimeError("Google Gemini LLM 未配置：需要 GEMINI_API_KEY")
            raise RuntimeError("LLM 未配置：需要 LLM_BASE_URL、LLM_MODEL 和 LLM_API_KEY")
        if self.provider == "google":
            return self._google_chat(
                messages,
                max_tokens=max_tokens,
                model=selected_model,
                trace_label=trace_label,
                thinking_level=thinking_level or self.brief_thinking_level,
            )
        payload: dict[str, Any] = {
            "model": selected_model,
            "messages": messages,
            "temperature": 0.2,
            "max_tokens": max_tokens,
            # Moark /chat/completions defaults stream=true; non-streaming JSON must opt out explicitly.
            "stream": False,
            "response_format": {"type": "json_object"},
        }
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        endpoint = f"{self.base_url}/chat/completions"
        with httpx.Client(timeout=self.timeout, transport=self.transport) as client:
            attempt = 0
            while True:
                attempt += 1
                started = time.monotonic()
                response = client.post(endpoint, headers=headers, json=payload)
                elapsed = (time.monotonic() - started) * 1000
                status = "success" if response.is_success else ("retry" if response.status_code in {400, 422} and attempt == 1 else "error")
                response_preview: Any
                try:
                    response_preview = response.json()
                except Exception:  # noqa: BLE001
                    response_preview = response.text[:4000]
                if self.tracer:
                    self.tracer.record(
                        "llm.request",
                        f"{trace_label}（第 {attempt} 次）",
                        status=status,
                        request={
                            "method": "POST",
                            "endpoint": endpoint,
                            "headers": headers,
                            "body": payload,
                        },
                        response={"status_code": response.status_code, "body": response_preview},
                        duration_ms=elapsed,
                        meta={"provider": self.provider, "model": selected_model},
                    )
                if response.status_code in {400, 422} and attempt == 1:
                    # Some OpenAI-compatible servers do not accept response_format.
                    payload.pop("response_format", None)
                    continue
                response.raise_for_status()
                break
        data = response.json()
        try:
            choice = data["choices"][0]
            message = choice["message"]
        except (KeyError, IndexError, TypeError) as exc:
            raise ValueError("LLM 响应缺少 choices[0].message") from exc
        finish_reason = choice.get("finish_reason")
        usage = data.get("usage") or {}
        completion_details = usage.get("completion_tokens_details") or {}
        content = message.get("content")
        reasoning = message.get("reasoning_content") or message.get("reasoning") or ""
        if isinstance(content, list):
            content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
        content = "" if content is None else str(content)
        recovered = _recover_json_text(content, str(reasoning))
        if finish_reason == "length":
            if recovered:
                return recovered
            raise RuntimeError(
                "LLM 输出达到 max_tokens 上限，finish_reason=length"
                f"（max_tokens={max_tokens}, completion_tokens={usage.get('completion_tokens')}, "
                f"reasoning_tokens={completion_details.get('reasoning_tokens')}）。"
                "推理内容占用了输出额度，JSON 未完成；请提高 LLM_BRIEF_MAX_TOKENS/LLM_JUDGE_MAX_TOKENS，"
                "或改用 qwen3-vl-plus 等非推理视觉模型。"
            )
        if not content.strip():
            if recovered:
                return recovered
            raise RuntimeError(
                f"LLM 返回的 content 为空（finish_reason={finish_reason}, reasoning_chars={len(str(reasoning))}）。"
                "请提高输出预算或改用支持正常 JSON content 的视觉模型。"
            )
        return recovered or content

    def _get_google_client(self) -> Any:
        if self.google_client is not None:
            return self.google_client
        if not self.api_key:
            raise RuntimeError("Google Gemini LLM 未配置：需要 GEMINI_API_KEY")
        try:
            from google import genai
        except ImportError as exc:  # pragma: no cover - dependency is pinned in requirements
            raise RuntimeError("缺少 google-genai，请运行: pip install google-genai") from exc
        self.google_client = genai.Client(api_key=self.api_key, http_options=google_http_options())
        return self.google_client

    def _google_chat(
        self,
        messages: list[dict[str, Any]],
        *,
        max_tokens: int,
        model: str,
        trace_label: str,
        thinking_level: str | None,
    ) -> str:
        system_instruction, google_input, trace_input = _google_input_from_messages(messages)
        model_name = model if model.startswith("models/") else f"models/{model}"
        generation_config: dict[str, Any] = {"max_output_tokens": max_tokens}
        if thinking_level:
            generation_config["thinking_level"] = thinking_level
        call_kwargs: dict[str, Any] = {
            "model": model_name,
            "input": google_input,
            "generation_config": generation_config,
            "response_format": {"type": "text", "mime_type": "application/json"},
        }
        if system_instruction:
            call_kwargs["system_instruction"] = system_instruction
        trace_body = {
            "model": model_name,
            "input": trace_input,
            "generation_config": generation_config,
            "response_format": call_kwargs.get("response_format"),
            "system_instruction": system_instruction,
        }
        endpoint = "google-genai:interactions.create"
        client = self._get_google_client()
        attempt = 0
        while True:
            attempt += 1
            started = time.monotonic()
            try:
                interaction = client.interactions.create(**call_kwargs, timeout=self.timeout)
            except Exception as exc:  # noqa: BLE001
                elapsed = (time.monotonic() - started) * 1000
                code = _google_error_code(exc)
                retry = code in {400, 422} and attempt == 1 and "response_format" in call_kwargs
                if self.tracer:
                    self.tracer.record(
                        "llm.request",
                        f"{trace_label}（第 {attempt} 次）",
                        status="retry" if retry else "error",
                        request={"method": "SDK", "endpoint": endpoint, "body": trace_body},
                        error=f"{type(exc).__name__}: {exc}",
                        duration_ms=elapsed,
                        meta={"provider": self.provider, "model": model},
                    )
                if retry:
                    call_kwargs.pop("response_format", None)
                    trace_body.pop("response_format", None)
                    continue
                raise RuntimeError(f"Google Gemini 请求失败（{type(exc).__name__}）: {exc}") from exc

            elapsed = (time.monotonic() - started) * 1000
            text = _google_interaction_text(interaction)
            interaction_status = _field(interaction, "status")
            usage = _google_jsonable(_field(interaction, "usage"))
            if self.tracer:
                self.tracer.record(
                    "llm.request",
                    f"{trace_label}（第 {attempt} 次）",
                    request={"method": "SDK", "endpoint": endpoint, "body": trace_body},
                    response={
                        "id": _field(interaction, "id"),
                        "model": _field(interaction, "model") or model,
                        "status": interaction_status,
                        "usage": usage,
                        "output_text": text[:4000],
                    },
                    duration_ms=elapsed,
                    meta={"provider": self.provider, "model": model},
                )
            if not text:
                raise RuntimeError(
                    f"Google Gemini 返回为空（status={interaction_status}, usage={usage}）。"
                    "请检查模型是否支持当前输入模态或提高输出预算。"
                )
            if str(interaction_status or "").lower() in {"incomplete", "budget_exceeded", "failed", "cancelled"}:
                recovered = _recover_json_text(text, "")
                if recovered:
                    return recovered
                raise RuntimeError(
                    f"Google Gemini 输出未完成（status={interaction_status}, max_output_tokens={max_tokens}, usage={usage}）。"
                    "可提高 GOOGLE_LLM_BRIEF_MAX_TOKENS / GOOGLE_LLM_JUDGE_MAX_TOKENS，或降低 thinking_level。"
                )
            return text

    def build_brief(
        self,
        spec: AssetSpec,
        idea: str,
        reference_paths: list[Path],
    ) -> AssetBrief:
        fallback = build_fallback_brief(self.project, spec, idea)
        if not self.configured:
            fallback.warnings.append("LLM 未配置，已使用确定性模板生成提示词")
            if self.tracer:
                self.tracer.record(
                    "llm.brief",
                    "使用模板生成美术 Brief",
                    status="skipped",
                    request={"provider": self.provider, "model": self.model, "idea": idea, "references": [str(path) for path in reference_paths]},
                    response=fallback.to_dict(),
                )
            return fallback

        starter = fallback.to_dict()
        starter["warnings"] = []
        content: list[dict[str, Any]] = [
            {
                "type": "text",
                "text": (
                    "User idea (it may be written in Chinese; interpret it and translate the intent into English):\n"
                    f"{idea.strip() or '(no extra idea provided)'}\n\n"
                    "Starter brief with the asset contract (refine the wording, but keep dimensions and other hard constraints):\n"
                    f"{json.dumps(starter, ensure_ascii=False, indent=2)}\n\n"
                    "Use any attached reference images only for palette, lighting, pixel craft, depth and shape language. "
                    "Return the final JSON brief with EVERY string value in English. Do not include Chinese characters or Chinese punctuation."
                ),
            }
        ]
        for path in reference_paths:
            if path.is_file() and path.stat().st_size <= 12 * 1024 * 1024:
                content.append(_image_part(path))

        messages = [
            {"role": "system", "content": build_brief_system_prompt(self.project, spec)},
            {"role": "user", "content": content},
        ]
        try:
            raw = _extract_json(
                self._chat(
                    messages,
                    max_tokens=self.brief_max_tokens,
                    model=self.brief_model,
                    trace_label="LLM 编写美术 Brief",
                    thinking_level=self.brief_thinking_level,
                )
            )
            merged = AssetBrief(
                asset_id=spec.id,
                concept=str(raw.get("concept") or fallback.concept).strip(),
                subject=str(raw.get("subject") or fallback.subject).strip(),
                visual_notes=_as_string_list(raw.get("visual_notes"), fallback.visual_notes),
                style_notes=_as_string_list(raw.get("style_notes"), fallback.style_notes),
                palette_notes=str(raw.get("palette_notes") or fallback.palette_notes).strip(),
                background_notes=str(raw.get("background_notes") or fallback.background_notes).strip(),
                semantic_prompt=str(raw.get("semantic_prompt") or fallback.semantic_prompt).strip(),
                negative_prompt=str(raw.get("negative_prompt") or fallback.negative_prompt).strip(),
                judge_focus=_as_string_list(raw.get("judge_focus"), fallback.judge_focus),
                used_llm=True,
                model=self.brief_model,
                provider=self.provider,
            )
            if self.tracer:
                self.tracer.record(
                    "llm.brief",
                    "解析 LLM 美术 Brief",
                    request={"asset_id": spec.id, "idea": idea},
                    response=merged.to_dict(),
                    meta={"provider": self.provider, "model": self.brief_model},
                )
            return merged
        except Exception as exc:  # noqa: BLE001 - keep the pipeline usable when an LLM provider fails
            fallback.warnings.append(f"LLM 生成 brief 失败，已回退模板：{type(exc).__name__}: {exc}")
            if self.tracer:
                self.tracer.record(
                    "llm.brief",
                    "LLM Brief 失败并回退模板",
                    status="error",
                    request={"asset_id": spec.id, "idea": idea, "references": [str(path) for path in reference_paths]},
                    response=fallback.to_dict(),
                    error=f"{type(exc).__name__}: {exc}",
                )
            return fallback

    def judge_candidate(
        self,
        spec: AssetSpec,
        brief: AssetBrief,
        image_path: Path,
    ) -> dict[str, Any]:
        if not self.configured:
            result = {"accepted": True, "score": 10.0, "issues": [], "strengths": ["未配置视觉 LLM，跳过语义审稿"], "skipped": True}
            if self.tracer:
                self.tracer.record(
                    "llm.judge",
                    "跳过视觉审稿",
                    status="skipped",
                    request={"asset_id": spec.id, "image": str(image_path)},
                    response=result,
                )
            return result

        content: list[dict[str, Any]] = [
            {"type": "text", "text": build_judge_prompt(self.project, spec, brief)},
            _image_part(image_path),
        ]
        try:
            raw = _extract_json(
                self._chat(
                    [
                        {"role": "system", "content": "Return a strict JSON object only. Be conservative and reject malformed assets."},
                        {"role": "user", "content": content},
                    ],
                    max_tokens=self.judge_max_tokens,
                    model=self.judge_model,
                    trace_label="LLM 审核候选素材",
                    thinking_level=self.judge_thinking_level,
                )
            )
            score = max(0.0, min(10.0, float(raw.get("score", 0))))
            accepted = bool(raw.get("accepted", False)) and score >= self.project.llm_judge_threshold
            result = {
                "accepted": accepted,
                "score": score,
                "issues": [str(v) for v in raw.get("issues", [])],
                "strengths": [str(v) for v in raw.get("strengths", [])],
                "skipped": False,
                "provider": self.provider,
                "model": self.judge_model,
            }
            if self.tracer:
                self.tracer.record(
                    "llm.judge",
                    "解析视觉审稿结果",
                    request={"asset_id": spec.id, "image": str(image_path), "score_threshold": self.project.llm_judge_threshold},
                    response=result,
                    meta={"provider": self.provider, "model": self.judge_model},
                )
            return result
        except Exception as exc:  # noqa: BLE001
            result = {
                "accepted": True,
                "score": self.project.llm_judge_threshold,
                "issues": [f"视觉审稿失败，按程序 QA 放行：{type(exc).__name__}: {exc}"],
                "strengths": [],
                "skipped": True,
            }
            if self.tracer:
                self.tracer.record(
                    "llm.judge",
                    "视觉审稿失败并放行",
                    status="error",
                    request={"asset_id": spec.id, "image": str(image_path)},
                    response=result,
                    error=f"{type(exc).__name__}: {exc}",
                )
            return result

