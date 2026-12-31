from __future__ import annotations

import os

from .base import ImageProvider, ProviderError
from .fal_flux import FalFluxProvider
from .google_image import GoogleImageProvider
from .mock import MockProvider
from .moark import MoarkProvider
from .replicate import ReplicateProvider


def build_provider(name: str | None = None, *, model: str | None = None, palette: list[str] | None = None) -> ImageProvider:
    selected = (name or os.environ.get("ART_FORGE_PROVIDER") or "mock").strip().lower()
    if selected in {"mock", "dry-run", "dryrun"}:
        # Mock drawing code uses a fixed semantic colour order; the project palette
        # is applied later by the real quantizer, so do not replace that order here.
        return MockProvider()
    if selected in {"fal-flux", "fal", "flux"}:
        return FalFluxProvider(model=model)
    if selected in {"replicate", "replicate-flux", "sdxl"}:
        return ReplicateProvider(model=model)
    if selected in {"google", "google-image", "google-genai", "gemini", "gemini-image"}:
        return GoogleImageProvider(model=model)
    if selected in {"moark", "moark-flux", "moark-klein", "moark-qwen", "moark-minimax", "gitee-ai"}:
        preset = {
            "moark-klein": "flux-3-image-klein",
            "moark-qwen": "qwen-image-2.1-viggle-turbo",
            "moark-minimax": "minimax-h3-image",
        }.get(selected)
        return MoarkProvider(model=model or preset)
    raise ProviderError(f"未知 provider: {selected}。可用: mock, moark, google, fal-flux, replicate")


__all__ = [
    "ImageProvider",
    "ProviderError",
    "build_provider",
    "MockProvider",
    "MoarkProvider",
    "GoogleImageProvider",
    "FalFluxProvider",
    "ReplicateProvider",
]

