from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path

from ..models import GenerationResult
from ..tracing import JobTracer


class ProviderError(RuntimeError):
    pass


class ImageProvider(ABC):
    name: str
    default_model: str

    @abstractmethod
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
        raise NotImplementedError

