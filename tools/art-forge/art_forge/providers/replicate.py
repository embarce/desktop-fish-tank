from __future__ import annotations

import math
import os
import time
from pathlib import Path
from typing import Any

import httpx

from ..models import GenerationResult
from ..tracing import JobTracer
from .base import ImageProvider, ProviderError


FLUX_RATIOS: list[tuple[str, float]] = [
    ("1:1", 1.0), ("5:4", 1.25), ("4:3", 1.333), ("3:2", 1.5), ("16:9", 1.777),
    ("21:9", 2.333), ("4:5", 0.8), ("3:4", 0.75), ("2:3", 0.667), ("9:16", 0.5625), ("9:21", 0.4286),
]


def _nearest_flux_ratio(width: int, height: int) -> str:
    ratio = width / height
    return min(FLUX_RATIOS, key=lambda item: abs(math.log(item[1] / ratio)))[0]


def _extract_output_url(output: Any) -> str | None:
    if isinstance(output, str):
        return output
    if isinstance(output, list) and output:
        first = output[0]
        if isinstance(first, str):
            return first
        if isinstance(first, dict):
            return first.get("url")
    if isinstance(output, dict):
        for key in ("url", "image", "urls"):
            value = output.get(key)
            if isinstance(value, str):
                return value
            if isinstance(value, list) and value and isinstance(value[0], str):
                return value[0]
    return None


class ReplicateProvider(ImageProvider):
    """Replicate predictions API; supports Flux models and SDXL model slugs."""

    name = "replicate"
    default_model = "black-forest-labs/flux-schnell"

    def __init__(self, model: str | None = None) -> None:
        self.token = os.environ.get("REPLICATE_API_TOKEN", "").strip()
        self.model = model or os.environ.get("REPLICATE_MODEL", self.default_model).strip()
        self.timeout = float(os.environ.get("REPLICATE_TIMEOUT_SECONDS", "180"))
        self.api_base = os.environ.get("REPLICATE_API_BASE", "https://api.replicate.com/v1").rstrip("/")

    def _headers(self) -> dict[str, str]:
        if not self.token:
            raise ProviderError("REPLICATE_API_TOKEN 未配置")
        return {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "Prefer": "wait=60",
        }

    def _input_for_model(self, prompt: str, negative_prompt: str, width: int, height: int, seed: int) -> dict[str, Any]:
        if "flux" in self.model.lower():
            full_prompt = prompt if not negative_prompt else f"{prompt}\n\nAvoid strictly: {negative_prompt}"
            return {
                "prompt": full_prompt,
                "seed": int(seed),
                "num_outputs": 1,
                "aspect_ratio": _nearest_flux_ratio(width, height),
                "output_format": "png",
            }
        return {
            "prompt": prompt,
            "negative_prompt": negative_prompt,
            "seed": int(seed),
            "width": int(width),
            "height": int(height),
            "num_outputs": 1,
        }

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
        payload = {"input": self._input_for_model(prompt, negative_prompt, width, height, seed)}
        deadline = time.monotonic() + self.timeout
        with httpx.Client(timeout=min(90, self.timeout)) as client:
            endpoint = f"{self.api_base}/models/{self.model}/predictions"
            response = client.post(endpoint, headers=headers, json=payload)
            try:
                response_body: Any = response.json()
            except Exception:  # noqa: BLE001
                response_body = response.text[:4000]
            if tracer:
                tracer.record(
                    "image.submit",
                    "提交 Replicate 图像生成任务",
                    status="success" if response.is_success else "error",
                    request={"method": "POST", "endpoint": endpoint, "headers": headers, "body": payload},
                    response={"status_code": response.status_code, "body": response_body},
                    meta={"provider": self.name, "model": self.model},
                )
            response.raise_for_status()
            prediction = response.json()
            while prediction.get("status") in {"starting", "processing"} and time.monotonic() < deadline:
                poll_url = prediction.get("urls", {}).get("get")
                if not poll_url:
                    break
                time.sleep(1.5)
                poll = client.get(poll_url, headers=headers)
                poll.raise_for_status()
                prediction = poll.json()
            if prediction.get("status") != "succeeded":
                raise ProviderError(f"Replicate 生成未成功: {prediction.get('status')} {prediction.get('error')}")
            image_url = _extract_output_url(prediction.get("output"))
            if not image_url:
                raise ProviderError(f"Replicate 响应中没有图片 URL: {prediction.get('output')}")
            download_started = time.monotonic()
            download = client.get(image_url, follow_redirects=True)
            download.raise_for_status()
            output_path.parent.mkdir(parents=True, exist_ok=True)
            output_path.write_bytes(download.content)
            if tracer:
                tracer.record(
                    "image.download",
                    "下载 Replicate 生成结果",
                    request={"method": "GET", "url": image_url},
                    response={"path": str(output_path), "bytes": len(download.content)},
                    duration_ms=(time.monotonic() - download_started) * 1000,
                    meta={"provider": self.name, "request_id": prediction.get("id")},
                )
        return GenerationResult(
            path=output_path,
            provider=self.name,
            model=self.model,
            seed=seed,
            request_id=prediction.get("id"),
            metadata={"status": prediction.get("status"), "metrics": prediction.get("metrics") or {}},
        )

