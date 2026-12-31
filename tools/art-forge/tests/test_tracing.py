from __future__ import annotations

from pathlib import Path

from art_forge.tracing import JobTracer, read_trace, sanitize_trace_value


def test_trace_redacts_secrets_data_urls_and_signed_url_queries() -> None:
    value = {
        "headers": {"Authorization": "Bearer super-secret", "Content-Type": "application/json"},
        "api_key": "also-secret",
        "max_tokens": 700,
        "image": {"type": "image_url", "image_url": {"url": "data:image/png;base64," + "A" * 240}},
        "file_url": "https://cdn.example/out.png?authorization=bce-auth-v1%2Fsecret&token=abc123&x=1",
        "long": "x" * 6000,
    }
    clean = sanitize_trace_value(value)
    dumped = str(clean)
    assert clean["headers"]["Authorization"] == "***"
    assert clean["api_key"] == "***"
    assert clean["max_tokens"] == 700
    assert len(clean["long"]) < 5200 and "truncated" in clean["long"]
    assert "super-secret" not in dumped and "also-secret" not in dumped
    assert "data:image/png;base64,<omitted 240 chars>" in clean["image"]["image_url"]["url"]
    assert "authorization=***" in clean["file_url"]
    assert "token=***" in clean["file_url"] and "abc123" not in dumped


def test_job_tracer_appends_and_reads_jsonl(tmp_path: Path) -> None:
    tracer = JobTracer(tmp_path, "job-1")
    tracer.record("step.one", "第一步", request={"prompt": "hello"}, response={"ok": True})
    tracer.record("step.two", "第二步", status="error", error="boom")
    events = read_trace(tmp_path)
    assert [event["id"] for event in events] == ["trace-001", "trace-002"]
    assert events[0]["request"] == {"prompt": "hello"}
    assert events[1]["status"] == "error" and events[1]["error"] == "boom"
    assert (tmp_path / "trace.jsonl").is_file()

