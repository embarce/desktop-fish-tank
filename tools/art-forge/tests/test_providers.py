from __future__ import annotations

from art_forge.providers.fal_flux import _find_url
from art_forge.providers.replicate import _extract_output_url, _nearest_flux_ratio


def test_replicate_flux_ratio_selection() -> None:
    assert _nearest_flux_ratio(1024, 1024) == "1:1"
    assert _nearest_flux_ratio(640, 560) == "5:4"
    assert _nearest_flux_ratio(768, 1344) == "9:16"
    assert _extract_output_url(["https://example.com/out.png"]) == "https://example.com/out.png"
    assert _extract_output_url([{"url": "https://example.com/first.png"}]) == "https://example.com/first.png"


def test_fal_payload_url_extraction() -> None:
    assert _find_url({"images": [{"url": "https://fal.run/image.png"}]}) == "https://fal.run/image.png"
    assert _find_url({"image_url": "https://fal.run/other.png"}) == "https://fal.run/other.png"
    assert _find_url({}) is None

