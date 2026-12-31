from __future__ import annotations

from typing import Any


# 本地网络代理直接写在代码里，不读取环境变量。
# 如代理端口变化，只改这一行；留空字符串表示不使用代理。
GOOGLE_PROXY_URL = "http://127.0.0.1:7890"


def google_http_options() -> dict[str, Any] | None:
    """Return google-genai HttpOptions dict with the local proxy written directly in code."""
    if not GOOGLE_PROXY_URL:
        return None
    return {
        "client_args": {"proxy": GOOGLE_PROXY_URL},
        "async_client_args": {"proxy": GOOGLE_PROXY_URL},
    }


def google_proxy_url() -> str | None:
    return GOOGLE_PROXY_URL or None
