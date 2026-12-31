from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
from PIL import Image

from art_forge.llm import LLMClient, _extract_json
from art_forge.project import load_project
from art_forge.prompts import build_fallback_brief
from art_forge.tracing import JobTracer, read_trace


def test_llm_merges_structured_brief_and_keeps_asset_contract(monkeypatch) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "openai-compatible")
    monkeypatch.delenv("MOARK_API_KEY", raising=False)
    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_BASE_URL", "https://llm.example/v1")
    monkeypatch.setenv("LLM_MODEL", "vision-test")
    project = load_project()
    spec = project.spec("fish-clown")
    client = LLMClient(project)

    response = {
        "concept": "a playful clownfish that chases bubbles",
        "subject": "an orange-and-cream clownfish with a rounded head and short fins",
        "visual_notes": ["large expressive eye", "two-pixel clusters"],
        "style_notes": ["bright teal contrast"],
        "palette_notes": "warm orange, cream white and deep brown outlines",
        "background_notes": "flat pure magenta background",
        "semantic_prompt": "cute original orange-and-cream clownfish, large eye, facing right",
        "negative_prompt": "text, watermark, extra fish",
        "judge_focus": ["single complete fish"],
    }
    monkeypatch.setattr(client, "_chat", lambda messages, max_tokens=1800, **kwargs: json.dumps(response, ensure_ascii=False))
    brief = client.build_brief(spec, "会追气泡", [])
    assert brief.used_llm and brief.model == "vision-test"
    assert brief.asset_id == spec.id
    assert brief.semantic_prompt.startswith("cute original")
    assert "flat pure magenta background" in brief.background_notes


def test_llm_judge_enforces_score_threshold_and_reports_issues(monkeypatch) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "openai-compatible")
    monkeypatch.delenv("MOARK_API_KEY", raising=False)
    monkeypatch.setenv("LLM_API_KEY", "test-key")
    monkeypatch.setenv("LLM_BASE_URL", "https://llm.example/v1")
    monkeypatch.setenv("LLM_MODEL", "vision-test")
    project = load_project()
    spec = project.spec("clam")
    client = LLMClient(project)
    brief = build_fallback_brief(project, spec, "贝壳")
    monkeypatch.setattr(
        client,
        "_chat",
        lambda messages, max_tokens=700, **kwargs: json.dumps(
            {"accepted": True, "score": 6.2, "issues": ["silhouette too small"], "strengths": ["consistent palette"]}, ensure_ascii=False
        ),
    )
    judge = client.judge_candidate(spec, brief, project.root / "README.md")
    # The image payload is just bytes in this mocked call; the score gate still applies.
    assert judge["score"] == 6.2
    assert judge["accepted"] is False
    assert judge["issues"] == ["silhouette too small"]


def test_moark_llm_uses_same_key_base_and_non_streaming_json(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "moark")
    monkeypatch.setenv("MOARK_API_KEY", "moark-shared-key")
    monkeypatch.setenv("MOARK_BASE_URL", "https://api.moark.com/v1")
    monkeypatch.setenv("MOARK_LLM_MODEL", "qwen-vl")
    monkeypatch.setenv("MOARK_LLM_BRIEF_MODEL", "qwen-vl")
    monkeypatch.setenv("MOARK_LLM_JUDGE_MODEL", "qwen-vl")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    project = load_project()
    spec = project.spec("fish-clown")
    reference = tmp_path / "reference.png"
    Image.new("RGB", (8, 8), "#43d5c1").save(reference)

    brief_payload = {
        "concept": "a playfully bubble-chasing clownfish",
        "subject": "an orange-and-cream clownfish with a rounded head and large eyes",
        "visual_notes": ["large eye", "rounded fins"],
        "style_notes": ["teal water against warm orange accents"],
        "palette_notes": "warm orange, cream white and deep brown outline",
        "background_notes": "flat pure magenta background",
        "semantic_prompt": "original cute orange-and-cream clownfish, big eye, facing right",
        "negative_prompt": "text, watermark, extra fish",
        "judge_focus": ["single complete fish"],
    }
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["auth"] = request.headers.get("authorization")
        captured["payload"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": json.dumps(brief_payload, ensure_ascii=False)}}]},
            request=request,
        )

    job_dir = tmp_path / "llm-job"
    tracer = JobTracer(job_dir, "llm-job")
    client = LLMClient(project, transport=httpx.MockTransport(handler), tracer=tracer)
    brief = client.build_brief(spec, "会追气泡", [reference])
    assert brief.used_llm and brief.provider == "moark"
    assert client.provider == "moark"
    assert client.base_url == "https://api.moark.com/v1"
    assert client.api_key == "moark-shared-key"
    assert client.model == "qwen3-vl-plus"
    assert captured["url"] == "https://api.moark.com/v1/chat/completions"
    assert captured["auth"] == "Bearer moark-shared-key"
    payload = captured["payload"]
    assert payload["model"] == "qwen3-vl-plus"
    assert payload["stream"] is False
    assert payload["response_format"] == {"type": "json_object"}
    user_content = payload["messages"][1]["content"]
    assert "EVERY string value in English" in user_content[0]["text"]
    image_parts = [part for part in user_content if part.get("type") == "image_url"]
    assert len(image_parts) == 1
    assert image_parts[0]["image_url"]["url"].startswith("data:image/png;base64,")
    assert image_parts[0]["image_url"]["detail"] == "high"
    events = read_trace(job_dir)
    request_event = next(event for event in events if event["step"] == "llm.request")
    assert request_event["request"]["headers"]["Authorization"] == "***"
    assert "<omitted" in request_event["request"]["body"]["messages"][1]["content"][1]["image_url"]["url"]
    assert "moark-shared-key" not in (job_dir / "trace.jsonl").read_text(encoding="utf-8")
    assert any(event["step"] == "llm.brief" for event in events)


def test_moark_llm_retries_without_response_format_on_422(monkeypatch) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "moark")
    monkeypatch.setenv("MOARK_API_KEY", "moark-key")
    monkeypatch.setenv("MOARK_LLM_MODEL", "qwen3-vl-plus")
    project = load_project()
    calls: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content)
        calls.append(payload)
        if len(calls) == 1:
            return httpx.Response(422, json={"error": "response_format unsupported"}, request=request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"accepted": true, "score": 9}'}}]},
            request=request,
        )

    client = LLMClient(project, transport=httpx.MockTransport(handler))
    assert client._chat([{"role": "user", "content": "hello"}]) == '{"accepted": true, "score": 9}'
    assert len(calls) == 2
    assert calls[0]["stream"] is False and "response_format" in calls[0]
    assert calls[1]["stream"] is False and "response_format" not in calls[1]


def test_moark_reasoning_truncation_has_actionable_error(monkeypatch) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "moark")
    monkeypatch.setenv("MOARK_API_KEY", "moark-key")
    monkeypatch.setenv("MOARK_LLM_MODEL", "DeepSeek-V4.1-Flash-1214")
    project = load_project()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "length",
                        "message": {"role": "assistant", "content": "", "reasoning_content": "long reasoning..."},
                    }
                ],
                "usage": {
                    "prompt_tokens": 579,
                    "completion_tokens": 700,
                    "total_tokens": 1279,
                    "completion_tokens_details": {"reasoning_tokens": 695},
                },
            },
            request=request,
        )

    client = LLMClient(project, transport=httpx.MockTransport(handler))
    with pytest.raises(RuntimeError, match="finish_reason=length") as error:
        client._chat([{"role": "user", "content": "hello"}], max_tokens=700)
    message = str(error.value)
    assert "reasoning_tokens=695" in message
    assert "qwen3-vl-plus" in message
    assert client.judge_max_tokens == 2400 and client.brief_max_tokens == 3200


def test_moark_separate_brief_and_judge_models_and_token_budgets(monkeypatch, tmp_path: Path) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "moark")
    monkeypatch.setenv("MOARK_API_KEY", "moark-key")
    monkeypatch.setenv("MOARK_LLM_BRIEF_MODEL", "deepseek-flash")
    monkeypatch.setenv("MOARK_LLM_JUDGE_MODEL", "qwen-vl")
    monkeypatch.setenv("LLM_BRIEF_MAX_TOKENS", "3333")
    monkeypatch.setenv("LLM_JUDGE_MAX_TOKENS", "2222")
    project = load_project()
    spec = project.spec("fish-clown")
    image = tmp_path / "judge.png"
    Image.new("RGB", (8, 8), "#FF00FF").save(image)
    seen: list[dict] = []

    brief_json = {
        "concept": "clownfish",
        "subject": "orange-and-cream clownfish",
        "visual_notes": ["large eye"],
        "style_notes": ["pixel art"],
        "palette_notes": "warm orange",
        "background_notes": "magenta background",
        "semantic_prompt": "cute clownfish",
        "negative_prompt": "text",
        "judge_focus": ["single fish"],
    }
    judge_json = {"accepted": True, "score": 9.1, "issues": [], "strengths": ["complete silhouette"]}

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content)
        seen.append(payload)
        result = brief_json if payload["model"] == "DeepSeek-V4.1-Flash-1214" else judge_json
        return httpx.Response(
            200,
            json={"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(result, ensure_ascii=False)}}]},
            request=request,
        )

    client = LLMClient(project, transport=httpx.MockTransport(handler))
    brief = client.build_brief(spec, "小丑鱼", [])
    judge = client.judge_candidate(spec, brief, image)
    assert client.brief_model == "DeepSeek-V4.1-Flash-1214"
    assert client.judge_model == "qwen3-vl-plus"
    assert seen[0]["model"] == "DeepSeek-V4.1-Flash-1214" and seen[0]["max_tokens"] == 3333
    assert seen[1]["model"] == "qwen3-vl-plus" and seen[1]["max_tokens"] == 2222
    assert judge["model"] == "qwen3-vl-plus" and judge["score"] == 9.1


def test_reasoning_only_output_recovers_complete_json(monkeypatch) -> None:
    monkeypatch.setenv("ART_FORGE_LLM_PROVIDER", "moark")
    monkeypatch.setenv("MOARK_API_KEY", "moark-key")
    monkeypatch.setenv("MOARK_LLM_BRIEF_MODEL", "DeepSeek-V4.1-Flash-1214")
    project = load_project()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {
                            "role": "assistant",
                            "content": "",
                            "reasoning_content": 'Let me think. Final answer: {"accepted": true, "score": 8.5, "issues": [], "strengths": ["ok"]}',
                        },
                    }
                ],
                "usage": {"completion_tokens": 120, "completion_tokens_details": {"reasoning_tokens": 80}},
            },
            request=request,
        )

    client = LLMClient(project, transport=httpx.MockTransport(handler))
    recovered = client._chat([{"role": "user", "content": "review"}], model=client.judge_model)
    assert _extract_json(recovered)["accepted"] is True
    assert _extract_json(recovered)["score"] == 8.5

