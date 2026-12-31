from __future__ import annotations

import base64
import io
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from art_forge.google_http import GOOGLE_PROXY_URL, google_http_options, google_proxy_url
from art_forge.google_params import (
    nearest_aspect_ratio,
    normalize_image_size,
    normalize_thinking_level,
    resolve_aspect_ratio,
)
from art_forge.llm import (
    GOOGLE_LLM_KNOWN_MODELS,
    LLMClient,
    resolve_google_llm_model,
)
from art_forge.project import load_project
from art_forge.providers import build_provider
from art_forge.providers.base import ProviderError
from art_forge.providers.google_image import (
    KNOWN_GOOGLE_IMAGE_MODELS,
    GoogleImageProvider,
    extract_google_interaction_image,
    resolve_google_image_model,
)
from art_forge.tracing import JobTracer, read_trace


_png_buffer = io.BytesIO()
Image.new("RGB", (2, 2), "#FF00FF").save(_png_buffer, format="PNG")
PNG_BASE64 = base64.b64encode(_png_buffer.getvalue()).decode("ascii")


class FakeImageInteractions:
    def __init__(self, interaction=None, error: Exception | None = None) -> None:
        self.calls: list[dict] = []
        self.interaction = interaction
        self.error = error

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return self.interaction


class FakeGoogleClient:
    def __init__(self, interactions) -> None:
        self.interactions = interactions


class FakeLLMInteractions:
    def __init__(self, responses: list[str] | None = None, error_first: Exception | None = None) -> None:
        self.responses = list(responses or [])
        self.error_first = error_first
        self.calls: list[dict] = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if self.error_first and len(self.calls) == 1:
            raise self.error_first
        text = self.responses.pop(0) if self.responses else "{}"
        return SimpleNamespace(
            id=f"interaction-{len(self.calls)}",
            model=kwargs["model"],
            status="completed",
            output_text=text,
            steps=[],
            usage={"total_tokens": 120},
        )


class FakeHTTPError(Exception):
    code = 400


def test_google_models_register_and_resolve_aliases() -> None:
    assert GOOGLE_PROXY_URL == "http://127.0.0.1:7890"
    assert google_proxy_url() == GOOGLE_PROXY_URL
    assert google_http_options() == {
        "client_args": {"proxy": GOOGLE_PROXY_URL},
        "async_client_args": {"proxy": GOOGLE_PROXY_URL},
    }
    assert normalize_thinking_level("HIGH", "medium") == "high"
    assert normalize_thinking_level("off", "medium") is None
    assert normalize_thinking_level("unknown", "medium") == "medium"
    assert normalize_image_size("4k", "2K") == "4K"
    assert normalize_image_size("8K", "2K") == "2K"
    assert nearest_aspect_ratio(1024, 1024) == "1:1"
    assert nearest_aspect_ratio(1344, 768) == "16:9"
    assert nearest_aspect_ratio(768, 1344) == "9:16"
    assert nearest_aspect_ratio(1024, 896) == "5:4"
    assert resolve_aspect_ratio("21:9", 1024, 1024) == "21:9"
    assert resolve_google_image_model("banana-3") == "gemini-nano-banana-3"
    assert resolve_google_image_model("models/gemini-nano-banana-3") == "gemini-nano-banana-3"
    assert resolve_google_llm_model("hydrogen") == "gemini-4-hydrogen"
    assert resolve_google_llm_model("models/gemini-4-hydrogen") == "gemini-4-hydrogen"
    provider = build_provider("google", model="banana-3")
    assert isinstance(provider, GoogleImageProvider)
    assert provider.model == "gemini-nano-banana-3"

    root = Path(__file__).resolve().parents[1]
    config = json.loads((root / "configs" / "models.json").read_text(encoding="utf-8"))
    google_image = next(item for item in config["providers"] if item["id"] == "google")
    assert google_image["default_model"] == GoogleImageProvider.default_model
    assert [item["id"] for item in google_image["models"]] == [item["id"] for item in KNOWN_GOOGLE_IMAGE_MODELS]
    google_llm = next(item for item in config["llm_providers"] if item["id"] == "google")
    assert google_llm["default_model"] == "gemini-4-hydrogen"
    assert [item["id"] for item in google_llm["models"]] == [item["id"] for item in GOOGLE_LLM_KNOWN_MODELS]


def test_google_clients_receive_direct_proxy_http_options(monkeypatch) -> None:
    from google import genai

    captured: list[dict] = []

    class DummyClient:
        def __init__(self, **kwargs) -> None:
            captured.append(kwargs)
            self.interactions = object()

    monkeypatch.setattr(genai, "Client", DummyClient)
    monkeypatch.setenv("GEMINI_API_KEY", "google-key")
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "google")
    provider = GoogleImageProvider()
    provider._client()
    assert captured[-1]["api_key"] == "google-key"
    assert captured[-1]["http_options"] == google_http_options()

    client = LLMClient(load_project())
    client._get_google_client()
    assert captured[-1]["api_key"] == "google-key"
    assert captured[-1]["http_options"] == google_http_options()


def test_extract_google_interaction_image_shapes() -> None:
    steps_interaction = SimpleNamespace(
        steps=[
            SimpleNamespace(type="thought", content=[]),
            SimpleNamespace(
                type="model_output",
                content=[
                    SimpleNamespace(type="text", text="done"),
                    SimpleNamespace(type="image", data=PNG_BASE64, mime_type="image/png", uri=None),
                ],
            ),
        ]
    )
    data, uri, mime, texts = extract_google_interaction_image(steps_interaction)
    assert data == PNG_BASE64 and uri is None and mime == "image/png" and texts == ["done"]

    output_image_interaction = SimpleNamespace(
        steps=[],
        output_image=SimpleNamespace(data=PNG_BASE64, mime_type="image/jpeg", uri=None),
        output_text="fallback text",
    )
    data, uri, mime, texts = extract_google_interaction_image(output_image_interaction)
    assert data == PNG_BASE64 and mime == "image/jpeg" and texts == ["fallback text"]


def test_google_image_provider_calls_interactions_and_writes_png(tmp_path: Path) -> None:
    interaction = SimpleNamespace(
        id="int-image-1",
        model="models/gemini-nano-banana-3",
        status="completed",
        usage={"total_tokens": 88},
        output_text="",
        steps=[
            SimpleNamespace(
                type="model_output",
                content=[
                    SimpleNamespace(type="text", text="rendered"),
                    SimpleNamespace(type="image", data=PNG_BASE64, mime_type="image/png", uri=None),
                ],
            )
        ],
    )
    fake_interactions = FakeImageInteractions(interaction=interaction)
    client = FakeGoogleClient(fake_interactions)
    provider = GoogleImageProvider(client=client)
    output = tmp_path / "google.png"
    job_dir = tmp_path / "trace-job"
    tracer = JobTracer(job_dir, "trace-job")
    result = provider.generate(
        prompt="Create one pixel-art fish on flat magenta.",
        negative_prompt="text, watermark",
        width=1024,
        height=1024,
        seed=5,
        output_path=output,
        asset_id="fish-clown",
        role="fish",
        tracer=tracer,
    )
    assert len(fake_interactions.calls) == 1
    call = fake_interactions.calls[0]
    assert call["model"] == "models/gemini-nano-banana-3"
    assert call["response_modalities"] == ["image", "text"]
    assert call["generation_config"] == {
        "thinking_level": "medium",
        "image_config": {"image_size": "2K", "aspect_ratio": "1:1"},
    }
    assert "Create one pixel-art fish" in call["input"] and "Avoid: text, watermark" in call["input"]
    assert call["timeout"] == provider.timeout
    assert output.read_bytes() == base64.b64decode(PNG_BASE64)
    assert Image.open(output).format == "PNG"
    assert result.provider == "google" and result.model == "gemini-nano-banana-3"
    assert result.request_id == "int-image-1"
    assert result.metadata["image_size"] == "2K"
    assert result.metadata["thinking_level"] == "medium"
    assert result.metadata["aspect_ratio"] == "1:1"
    events = read_trace(job_dir)
    assert any(event["step"] == "image.submit" for event in events)
    assert any(event["step"] == "image.download" for event in events)
    trace_text = (job_dir / "trace.jsonl").read_text(encoding="utf-8")
    assert PNG_BASE64 not in trace_text


def test_google_image_provider_normalizes_sdk_params_and_derives_aspect(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("GOOGLE_IMAGE_SIZE", "4k")
    monkeypatch.setenv("GOOGLE_IMAGE_THINKING_LEVEL", "HIGH")
    monkeypatch.delenv("GOOGLE_IMAGE_ASPECT_RATIO", raising=False)
    interaction = SimpleNamespace(
        id="int-portrait",
        model="models/gemini-nano-banana-3",
        status="completed",
        usage=None,
        output_text="",
        steps=[SimpleNamespace(type="model_output", content=[SimpleNamespace(type="image", data=PNG_BASE64, mime_type="image/png", uri=None)])],
    )
    fake_interactions = FakeImageInteractions(interaction=interaction)
    provider = GoogleImageProvider(client=FakeGoogleClient(fake_interactions))
    result = provider.generate(
        prompt="tall pillar",
        negative_prompt="",
        width=768,
        height=1344,
        seed=1,
        output_path=tmp_path / "portrait.png",
        asset_id="pillar-west",
        role="scenery",
    )
    call = fake_interactions.calls[0]
    assert call["generation_config"] == {
        "thinking_level": "high",
        "image_config": {"image_size": "4K", "aspect_ratio": "9:16"},
    }
    assert result.metadata["image_size"] == "4K"
    assert result.metadata["aspect_ratio"] == "9:16"


def test_google_image_provider_reports_text_only_response(tmp_path: Path) -> None:
    interaction = SimpleNamespace(
        id="int-no-image",
        model="models/gemini-nano-banana-3",
        status="completed",
        usage=None,
        output_text="",
        steps=[SimpleNamespace(type="model_output", content=[SimpleNamespace(type="text", text="blocked by policy")])],
    )
    provider = GoogleImageProvider(client=FakeGoogleClient(FakeImageInteractions(interaction=interaction)))
    with pytest.raises(ProviderError, match="blocked by policy"):
        provider.generate(
            prompt="fish",
            negative_prompt="",
            width=1024,
            height=1024,
            seed=1,
            output_path=tmp_path / "missing.png",
            asset_id="fish-clown",
            role="fish",
        )


def test_google_llm_brief_and_judge_use_interactions(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "google")
    monkeypatch.setenv("GEMINI_API_KEY", "google-test-key")
    monkeypatch.setenv("GOOGLE_LLM_BRIEF_MODEL", "hydrogen")
    monkeypatch.setenv("GOOGLE_LLM_JUDGE_MODEL", "gemini-flash")
    monkeypatch.setenv("GOOGLE_LLM_BRIEF_THINKING_LEVEL", "HIGH")
    monkeypatch.setenv("GOOGLE_LLM_JUDGE_THINKING_LEVEL", "MEDIUM")
    project = load_project()
    spec = project.spec("fish-clown")
    reference = tmp_path / "ref.png"
    Image.new("RGB", (4, 4), "#FF00FF").save(reference)
    candidate = tmp_path / "judge.png"
    Image.new("RGB", (4, 4), "#FF00FF").save(candidate)

    brief_payload = {
        "concept": "a playful bubble-chasing clownfish",
        "subject": "rounded orange-and-cream clownfish with large eye",
        "visual_notes": ["bold silhouette", "two-pixel clusters"],
        "style_notes": ["bright handcrafted pixel art"],
        "palette_notes": "warm orange, cream and deep brown outline",
        "background_notes": "flat pure magenta background",
        "semantic_prompt": "rounded orange-and-cream clownfish, large expressive eye, facing right",
        "negative_prompt": "text, watermark",
        "judge_focus": ["single complete fish"],
    }
    judge_payload = {"accepted": True, "score": 8.8, "issues": [], "strengths": ["clean silhouette"]}
    fake_interactions = FakeLLMInteractions(
        responses=[json.dumps(brief_payload), json.dumps(judge_payload)]
    )
    tracer = JobTracer(tmp_path / "google-job", "google-job")
    client = LLMClient(project, tracer=tracer, google_client=FakeGoogleClient(fake_interactions))
    assert client.provider == "google"
    assert client.brief_model == "gemini-4-hydrogen"
    assert client.judge_model == "gemini-2.5-flash"
    assert client.brief_max_tokens == 65536 and client.judge_max_tokens == 16384

    brief = client.build_brief(spec, "会追气泡的小丑鱼", [reference])
    assert brief.used_llm and brief.provider == "google"
    assert brief.semantic_prompt.startswith("rounded orange-and-cream")
    brief_call = fake_interactions.calls[0]
    assert brief_call["model"] == "models/gemini-4-hydrogen"
    assert brief_call["generation_config"] == {"max_output_tokens": 65536, "thinking_level": "high"}
    assert brief_call["response_format"] == {"type": "text", "mime_type": "application/json"}
    assert "LANGUAGE REQUIREMENT" in brief_call["system_instruction"]
    assert isinstance(brief_call["input"], list)
    assert brief_call["input"][0]["type"] == "text"
    image_part = next(part for part in brief_call["input"] if part["type"] == "image")
    assert image_part["mime_type"] == "image/png"
    assert image_part["data"] and image_part["data"] != "[omitted]"

    judge = client.judge_candidate(spec, brief, candidate)
    assert judge["accepted"] is True and judge["score"] == 8.8 and judge["model"] == "gemini-2.5-flash"
    judge_call = fake_interactions.calls[1]
    assert judge_call["model"] == "models/gemini-2.5-flash"
    assert judge_call["generation_config"] == {"max_output_tokens": 16384, "thinking_level": "medium"}
    events = read_trace(tmp_path / "google-job")
    assert len([event for event in events if event["step"] == "llm.request"]) == 2
    trace_text = (tmp_path / "google-job" / "trace.jsonl").read_text(encoding="utf-8")
    assert "google-test-key" not in trace_text
    assert str(PNG_BASE64) not in trace_text
    assert "<omitted" in trace_text


def test_google_llm_retries_without_response_format_on_400(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "google")
    monkeypatch.setenv("GEMINI_API_KEY", "google-key")
    monkeypatch.setenv("GOOGLE_LLM_BRIEF_MODEL", "gemini-4-hydrogen")
    project = load_project()
    fake_interactions = FakeLLMInteractions(
        responses=['{"accepted": true, "score": 9, "issues": [], "strengths": ["ok"]}'],
        error_first=FakeHTTPError("response_format unsupported"),
    )
    client = LLMClient(project, google_client=FakeGoogleClient(fake_interactions))
    raw = client._chat([{"role": "user", "content": "hello"}], max_tokens=100, model="gemini-4-hydrogen")
    assert json.loads(raw)["score"] == 9
    assert len(fake_interactions.calls) == 2
    assert "response_format" in fake_interactions.calls[0]
    assert "response_format" not in fake_interactions.calls[1]
