from __future__ import annotations

import json
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, quote_plus, urlencode, urlsplit, urlunsplit


_DATA_URL_RE = re.compile(r"data:(image/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)")
_SECRET_QUERY_RE = re.compile(
    r"(?i)(authorization|access_token|refresh_token|token|signature|secret|api[_-]?key)=([^&#\s]+)"
)
_SENSITIVE_KEYS = {
    "authorization",
    "api_key",
    "apikey",
    "access_token",
    "refresh_token",
    "token",
    "password",
    "secret",
    "key",
}


def _sensitive_key(key: str) -> bool:
    lowered = key.strip().lower().replace("-", "_")
    return (
        lowered in _SENSITIVE_KEYS
        or lowered.endswith("_api_key")
        or lowered.endswith("_access_token")
        or lowered.endswith("_secret")
        or lowered.endswith("_password")
    )


def _redact_url(value: str) -> str:
    if "://" not in value:
        return _SECRET_QUERY_RE.sub(r"\1=***", value)
    try:
        parts = urlsplit(value)
        if not parts.query:
            return _SECRET_QUERY_RE.sub(r"\1=***", value)
        pairs: list[str] = []
        for key, item in parse_qsl(parts.query, keep_blank_values=True):
            if _sensitive_key(key) or key.lower() == "authorization":
                pairs.append(f"{quote_plus(key)}=***")
            else:
                pairs.append(urlencode([(key, item)]))
        return urlunsplit((parts.scheme, parts.netloc, parts.path, "&".join(pairs), parts.fragment))
    except ValueError:
        return _SECRET_QUERY_RE.sub(r"\1=***", value)


def sanitize_trace_value(value: Any, *, key: str | None = None, max_string: int = 5000, depth: int = 0) -> Any:
    """Redact credentials, signed-URL query values and embedded image Base64 payloads."""
    if key and _sensitive_key(key):
        return "***"
    if depth > 12:
        return "<max-depth>"
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        sanitized = _redact_url(value)
        sanitized = _DATA_URL_RE.sub(
            lambda match: f"data:{match.group(1)};base64,<omitted {len(match.group(2))} chars>",
            sanitized,
        )
        if len(sanitized) > max_string:
            omitted = len(sanitized) - max_string
            sanitized = f"{sanitized[:max_string]}\n... <truncated {omitted} chars>"
        return sanitized
    if isinstance(value, dict):
        return {
            str(item_key): sanitize_trace_value(item_value, key=str(item_key), max_string=max_string, depth=depth + 1)
            for item_key, item_value in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [sanitize_trace_value(item, max_string=max_string, depth=depth + 1) for item in value]
    if isinstance(value, bytes):
        return f"<bytes length={len(value)}>"
    if isinstance(value, Path):
        return str(value)
    return sanitize_trace_value(str(value), max_string=max_string, depth=depth + 1)


class JobTracer:
    """Append-only per-job request/result trace stored next to job.json."""

    def __init__(self, job_dir: Path, job_id: str | None = None) -> None:
        self.job_dir = job_dir
        self.job_id = job_id or job_dir.name
        self.path = job_dir / "trace.jsonl"
        self._lock = threading.Lock()
        self._seq = 0
        if self.path.is_file():
            try:
                self._seq = sum(1 for line in self.path.read_text(encoding="utf-8").splitlines() if line.strip())
            except OSError:
                self._seq = 0

    def record(
        self,
        step: str,
        label: str,
        *,
        status: str = "success",
        request: Any = None,
        response: Any = None,
        error: str | None = None,
        duration_ms: float | None = None,
        meta: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            self.job_dir.mkdir(parents=True, exist_ok=True)
            self._seq += 1
            event = {
                "id": f"trace-{self._seq:03d}",
                "seq": self._seq,
                "timestamp": datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds"),
                "step": step,
                "label": label,
                "status": status,
                "request": sanitize_trace_value(request),
                "response": sanitize_trace_value(response),
                "error": sanitize_trace_value(error) if error else None,
                "duration_ms": round(duration_ms, 2) if duration_ms is not None else None,
                "meta": sanitize_trace_value(meta or {}),
            }
            with self.path.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(event, ensure_ascii=False) + "\n")
            return event


def read_trace(job_dir: Path) -> list[dict[str, Any]]:
    path = job_dir / "trace.jsonl"
    if not path.is_file():
        return []
    events: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            value = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            events.append(value)
    return events

