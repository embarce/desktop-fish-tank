from __future__ import annotations

import base64
import io
import json
from pathlib import Path

import httpx
import pytest
from PIL import Image

from art_forge.llm import MOARK_LLM_KNOWN_MODELS
from art_forge.providers import build_provider
from art_forge.providers.moark import MoarkProvider, extract_moark_image_source, fit_moark_prompt, model_request_size, model_transport, resolve_moark_model
from art_forge.tracing import JobTracer, read_trace


_png_buffer = io.BytesIO()
Image.new("RGB", (1, 1), "#FF00FF").save(_png_buffer, format="PNG")
PNG_1X1 = base64.b64encode(_png_buffer.getvalue()).decode("ascii")


def test_moark_known_model_aliases_and_unknown_passthrough() -> None:
    assert resolve_moark_model("klein") == "flux-3-image-klein"
    assert resolve_moark_model("qwen-turbo") == "qwen-image-2.1-viggle-turbo"
    assert resolve_moark_model("minimax") == "minimax-h3-image"
    assert resolve_moark_model("LongCat-Image") == "LongCat-Image"
    assert resolve_moark_model("flux2-9b") == "FLUX.2-klein-9B"
    assert resolve_moark_model("z-image") == "z-image-turbo"
    assert resolve_moark_model("wan") == "wan2.7-image"
    assert resolve_moark_model("qwen-pro") == "qwen-image-2.0-pro"
    assert resolve_moark_model("new-model-2027") == "new-model-2027"
    provider = build_provider("moark-qwen")
    assert isinstance(provider, MoarkProvider)
    assert provider.model == "qwen-image-2.1-viggle-turbo"


def test_moark_prompt_fits_2000_character_api_limit() -> None:
    prompt = "A" * 1800
    negative = "blurry, text, watermark, " * 100
    fitted = fit_moark_prompt(prompt, negative)
    assert len(fitted) <= 2000
    assert fitted.startswith(prompt)
    assert "Avoid strictly:" in fitted
    # Semantic prompt remains intact; only the lower-priority negative tail is clipped.
    assert len(fit_moark_prompt("short subject", negative)) <= 2000


def test_moark_extracts_common_output_shapes() -> None:
    assert extract_moark_image_source({"data": [{"b64_json": "abc"}]}) == ("b64", "abc")
    assert extract_moark_image_source({"images": [{"url": "https://cdn.example/a.png"}]}) == ("url", "https://cdn.example/a.png")
    assert extract_moark_image_source([{"image_url": "https://cdn.example/b.png"}]) == ("url", "https://cdn.example/b.png")
    assert extract_moark_image_source({"file_url": "https://cdn.example/c.png"}) == ("url", "https://cdn.example/c.png")
    data_url = "data:image/png;base64,abc"
    assert extract_moark_image_source({"image_url": data_url}) == ("b64_data_url", data_url)


def test_moark_async_submit_poll_and_base64_download(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("MOARK_API_KEY", "moark-test-token")
    monkeypatch.setenv("MOARK_BASE_URL", "https://api.moark.com/v1")
    monkeypatch.setenv("MOARK_MODEL", "klein")
    get_calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer moark-test-token"
        if request.method == "POST" and request.url.path == "/v1/async/images/generations":
            body = json.loads(request.content)
            assert body["model"] == "flux-3-image-klein"
            assert body["size"] == "1024x1024"
            assert set(body) == {"model", "prompt", "size"}
            assert len(body["prompt"]) <= 2000
            return httpx.Response(
                200,
                json={
                    "task_id": "task-123",
                    "status": "waiting",
                    "created_at": "2026-12-27T00:00:00Z",
                    "urls": {"get": "https://api.moark.com/v1/task/task-123"},
                },
                request=request,
            )
        if request.method == "GET" and request.url.path == "/v1/task/task-123":
            get_calls["count"] += 1
            if get_calls["count"] == 1:
                return httpx.Response(
                    200,
                    json={"task_id": "task-123", "status": "in_progress"},
                    request=request,
                )
            return httpx.Response(
                200,
                json={
                    "task_id": "task-123",
                    "status": "success",
                    "created_at": "2026-12-27T00:00:00Z",
                    "completed_at": "2026-12-27T00:00:10Z",
                    "price": 0.18,
                    "currency": "CNY",
                    "output": {"data": [{"b64_json": PNG_1X1}]},
                },
                request=request,
            )
        raise AssertionError(f"unexpected request: {request.method} {request.url}")

    output = tmp_path / "moark.png"
    provider = MoarkProvider(transport=httpx.MockTransport(handler), poll_interval=0)
    result = provider.generate(
        prompt="pixel art fish on magenta background",
        negative_prompt="text, watermark, extra fish",
        width=640,
        height=560,
        seed=9,
        output_path=output,
        asset_id="fish-clown",
        role="fish",
        bg_key="#FF00FF",
    )
    assert get_calls["count"] == 2
    assert output.is_file() and output.stat().st_size > 0
    assert Image.open(output).format == "PNG"
    assert result.provider == "moark"
    assert result.model == "flux-3-image-klein"
    assert result.request_id == "task-123"
    assert result.metadata["price"] == 0.18
    assert result.metadata["requested_size"] == "1024x1024"
    assert result.metadata["transport"] == "async"


def test_moark_downloads_image_url_from_immediate_success(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("MOARK_API_KEY", "token")
    image_bytes = b"fake-png-download"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            return httpx.Response(
                200,
                json={
                    "task_id": "task-url",
                    "status": "success",
                    "created_at": "2026-12-27T00:00:00Z",
                    "output": {"file_url": "https://cdn.moark.test/result.png?authorization=secret-token&token=abc123"},
                },
                request=request,
            )
        if request.method == "GET" and request.url.host == "cdn.moark.test" and request.url.path == "/result.png":
            return httpx.Response(200, content=image_bytes, request=request)
        raise AssertionError(f"unexpected request: {request.method} {request.url}")

    output = tmp_path / "url.png"
    job_dir = tmp_path / "job"
    tracer = JobTracer(job_dir, "job-url")
    provider = MoarkProvider(transport=httpx.MockTransport(handler), poll_interval=0)
    provider.generate(
        prompt="background",
        negative_prompt="",
        width=1024,
        height=896,
        seed=1,
        output_path=output,
        asset_id="bg-immersive",
        role="background",
        tracer=tracer,
    )
    assert output.read_bytes() == image_bytes
    events = read_trace(job_dir)
    assert any(event["step"] == "image.submit" for event in events)
    assert any(event["step"] == "image.download" for event in events)
    trace_text = (job_dir / "trace.jsonl").read_text(encoding="utf-8")
    assert "secret-token" not in trace_text and "abc123" not in trace_text
    assert '"Authorization": "***"' in trace_text


def test_models_json_matches_moark_provider_presets() -> None:
    root = Path(__file__).resolve().parents[1]
    config = json.loads((root / "configs" / "models.json").read_text(encoding="utf-8"))
    moark = next(item for item in config["providers"] if item["id"] == "moark")
    assert moark["default_model"] == MoarkProvider.default_model
    ids = [item["id"] for item in moark["models"]]
    assert ids == [
        "flux-3-image-klein",
        "minimax-h3-image",
        "qwen-image-2.1-viggle-turbo",
        "flux-1-schnell",
        "LongCat-Image",
        "FLUX.2-klein-9B",
        "z-image-turbo",
        "wan2.7-image",
        "qwen-image-2.0-pro",
    ]
    llm = next(item for item in config["llm_providers"] if item["id"] == "moark")
    assert llm["default_model"] == "qwen3-vl-plus"
    assert [item["id"] for item in llm["models"]] == [item["id"] for item in MOARK_LLM_KNOWN_MODELS]


def test_model_request_size_is_universal_and_transport_routes_models() -> None:
    # Every Moark model catalog exposes a 1024x1024 tier; optional fields are omitted globally.
    assert model_request_size(1024, 1024) == "1024x1024"
    assert model_request_size(1344, 768) == "1024x1024"
    assert model_request_size(768, 1344) == "1024x1024"
    assert model_transport("minimax-h3-image") == "async"
    assert model_transport("qwen-image-2.1-viggle-turbo") == "async"
    assert model_transport("flux-3-image-klein") == "async"
    for model in ("FLUX.2-klein-9B", "z-image-turbo", "wan2.7-image", "qwen-image-2.0-pro"):
        assert model_transport(model) == "sync"
    assert model_transport("new-model-2027") == "async"


def test_async_model_submits_only_core_fields(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("MOARK_API_KEY", "moark-test-token")
    monkeypatch.setenv("MOARK_BASE_URL", "https://api.moark.com/v1")
    monkeypatch.setenv("MOARK_MODEL", "qwen-image-2.1-viggle-turbo")
    submitted: dict = {}
    image_bytes = base64.b64decode(PNG_1X1)

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/async/images/generations":
            submitted.update(json.loads(request.content))
            return httpx.Response(
                200,
                json={
                    "task_id": "task-qwen",
                    "status": "success",
                    "created_at": 1798379567297,
                    "completed_at": 1798379568663,
                    "price": 0.2,
                    "currency": "CNY",
                    "output": {"file_url": "https://cdn.moark.test/task-qwen.png"},
                },
                request=request,
            )
        if request.method == "GET" and request.url.host == "cdn.moark.test":
            return httpx.Response(200, content=image_bytes, request=request)
        raise AssertionError(f"unexpected request: {request.method} {request.url}")

    output = tmp_path / "qwen.png"
    provider = MoarkProvider(transport=httpx.MockTransport(handler), poll_interval=0)
    result = provider.generate(
        prompt="pixel art fish on magenta background",
        negative_prompt="text, watermark",
        width=1024,
        height=896,
        seed=1,
        output_path=output,
        asset_id="bg-immersive",
        role="background",
    )
    assert set(submitted) == {"model", "prompt", "size"}
    assert submitted["model"] == "qwen-image-2.1-viggle-turbo"
    assert submitted["size"] == "1024x1024"
    assert output.read_bytes() == image_bytes
    assert Image.open(output).format == "PNG"
    assert result.metadata["requested_size"] == "1024x1024"
    assert result.metadata["transport"] == "async"
    assert result.metadata["price"] == 0.2


def test_sync_model_posts_to_sync_endpoint_and_downloads_url(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("MOARK_API_KEY", "moark-test-token")
    monkeypatch.setenv("MOARK_BASE_URL", "https://api.moark.com/v1")
    monkeypatch.setenv("MOARK_MODEL", "flux2-9b")
    submitted: dict = {}
    image_bytes = base64.b64decode(PNG_1X1)
    job_dir = tmp_path / "job"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST" and request.url.path == "/v1/images/generations":
            submitted.update(json.loads(request.content))
            return httpx.Response(
                200,
                json={"created": 1798381149173, "data": [{"url": "https://cdn.moark.test/sync.png"}]},
                request=request,
            )
        if request.method == "GET" and request.url.host == "cdn.moark.test":
            return httpx.Response(200, content=image_bytes, request=request)
        raise AssertionError(f"unexpected request: {request.method} {request.url}")

    tracer = JobTracer(job_dir, "job-sync")
    provider = MoarkProvider(transport=httpx.MockTransport(handler), poll_interval=0)
    result = provider.generate(
        prompt="pixel art fish on magenta background",
        negative_prompt="text, watermark",
        width=1344,
        height=768,
        seed=1,
        output_path=tmp_path / "sync.png",
        asset_id="dragon",
        role="life",
        tracer=tracer,
    )
    assert set(submitted) == {"model", "prompt", "size"}
    assert submitted["model"] == "FLUX.2-klein-9B"
    assert submitted["size"] == "1024x1024"
    assert result.model == "FLUX.2-klein-9B"
    assert result.request_id == "sync-1798381149173"
    assert result.metadata["transport"] == "sync"
    assert result.metadata["requested_size"] == "1024x1024"
    assert (tmp_path / "sync.png").read_bytes() == image_bytes
    events = read_trace(job_dir)
    submit = next(event for event in events if event["step"] == "image.submit")
    assert submit["request"]["endpoint"] == "https://api.moark.com/v1/images/generations"
    assert submit["request"]["body"]["size"] == "1024x1024"
    assert any(event["step"] == "image.download" for event in events)


def test_sync_model_surfaces_api_error(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("MOARK_API_KEY", "moark-test-token")
    monkeypatch.setenv("MOARK_BASE_URL", "https://api.moark.com/v1")
    monkeypatch.setenv("MOARK_MODEL", "FLUX.2-klein-9B")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400,
            json={"error": {"code": "400", "message": "参数无效 'size'", "type": "invalid_request_error"}},
            request=request,
        )

    provider = MoarkProvider(transport=httpx.MockTransport(handler), poll_interval=0)
    with pytest.raises(Exception, match="参数无效 'size'"):
        provider.generate(
            prompt="fish",
            negative_prompt="",
            width=1024,
            height=1024,
            seed=1,
            output_path=tmp_path / "sync-error.png",
            asset_id="fish-clown",
            role="fish",
        )
