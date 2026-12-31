from __future__ import annotations

import os
import time
from pathlib import Path
from typing import Any

import httpx

from ..models import GenerationResult
from ..tracing import JobTracer
from .base import ImageProvider, ProviderError


def _find_url(payload: dict[str, Any]) -> str | None:
    images = payload.get("images")
    if isinstance(images, list) and images:
        first = images[0]
        if isinstance(first, dict):
            return first.get("url")
    for key in ("url", "image_url"):
        if isinstance(payload.get(key), str):
            return payload[key]
    return None


class FalFluxProvider(ImageProvider):
    name = "fal-flux"
    default_model = "fal-ai/flux/dev"

    def __init__(self, model: str | None = None) -> None:
        self.api_key = os.environ.get("FAL_KEY", "").strip()
        self.model = model or os.environ.get("FAL_FLUX_MODEL", self.default_model).strip()
        self.timeout = float(os.environ.get("FAL_TIMEOUT_SECONDS", "180"))
        self.queue_base = os.environ.get("FAL_QUEUE_BASE", "https://queue.fal.run").rstrip("/")
        self.sync_base = os.environ.get("FAL_SYNC_BASE", "https://fal.run").rstrip("/")

    def _headers(self) -> dict[str, str]:
        if not self.api_key:
            raise ProviderError("FAL_KEY 未配置")
        return {"Authorization": f"Key {self.api_key}", "Content-Type": "application/json"}

    @staticmethod
    def _absolute(url: str, base: str) -> str:
        return url if url.startswith("http") else f"{base}/{url.lstrip('/')}"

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
        full_prompt = prompt if not negative_prompt else f"{prompt}\n\nAvoid strictly: {negative_prompt}"
        payload = {
            "prompt": full_prompt,
            "image_size": {"width": width, "height": height},
            "seed": int(seed),
            "num_images": 1,
            "output_format": "png",
            "enable_safety_checker": True,
        }
        headers = self._headers()
        deadline = time.monotonic() + self.timeout
        with httpx.Client(timeout=min(90, self.timeout)) as client:
            endpoint = f"{self.queue_base}/{self.model}"
            submit = client.post(endpoint, headers=headers, json=payload)
            try:
                submit_body: Any = submit.json()
            except Exception:  # noqa: BLE001
                submit_body = submit.text[:4000]
            if tracer:
                tracer.record(
                    "image.submit",
                    "提交 fal.ai 图像生成任务",
                    status="success" if submit.is_success else "error",
                    request={"method": "POST", "endpoint": endpoint, "headers": headers, "body": payload},
                    response={"status_code": submit.status_code, "body": submit_body},
                    meta={"provider": self.name, "model": self.model},
                )
            submit.raise_for_status()
            queued = submit.json()
            request_id = queued.get("request_id")
            status_url = queued.get("status_url")
            response_url = queued.get("response_url")
            if not status_url or not response_url:
                # Some compatible gateways return the final payload immediately.
                image_url = _find_url(queued)
                final = queued
            else:
                status_url = self._absolute(str(status_url), self.queue_base)
                response_url = self._absolute(str(response_url), self.queue_base)
                final = None
                while time.monotonic() < deadline:
                    status_resp = client.get(status_url, headers=headers)
                    status_resp.raise_for_status()
                    status_data = status_resp.json()
                    state = str(status_data.get("status", "IN_QUEUE")).upper()
                    if state == "COMPLETED":
                        response = client.get(response_url, headers=headers)
                        response.raise_for_status()
                        final = response.json()
                        break
                    if state in {"FAILED", "CANCELLED", "ERROR"}:
                        raise ProviderError(f"fal.ai 队列任务失败: {status_data}")
                    time.sleep(1.5)
                if final is None:
                    raise ProviderError(f"fal.ai 生成超时（{self.timeout:.0f}s）")
                image_url = _find_url(final)
            if not image_url:
                raise ProviderError(f"fal.ai 响应中没有图片 URL: {final}")
            download_started = time.monotonic()
            download = client.get(image_url, follow_redirects=True)
            download.raise_for_status()
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(download.content)
            if tracer:
                tracer.record(
                    "image.download",
                    "下载 fal.ai 生成结果",
                    request={"method": "GET", "url": image_url},
                    response={"path": str(output_path), "bytes": len(download.content)},
                    duration_ms=(time.monotonic() - download_started) * 1000,
                    meta={"provider": self.name, "request_id": request_id},
                )
        return GenerationResult(
            path=output_path,
            provider=self.name,
            model=self.model,
            seed=seed,
            request_id=str(request_id) if request_id else None,
            metadata={"status": "completed", "response_url": response_url},
        )

