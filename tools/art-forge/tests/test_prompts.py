from __future__ import annotations

import re

from art_forge.project import load_project
from art_forge.prompts import (
    build_brief_system_prompt,
    build_fallback_brief,
    build_judge_prompt,
    compose_generation_prompt,
)


CJK_RE = re.compile(r"[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]")


def test_transparent_asset_prompt_is_english_keyed_and_single_subject() -> None:
    project = load_project()
    spec = project.spec("fish-clown")
    brief = build_fallback_brief(project, spec, "一只圆滚滚的小丑鱼")
    prompt = compose_generation_prompt(brief, spec, project)
    assert "#FF00FF" in prompt
    assert "64x40" in prompt
    assert "3 frames" in prompt and "max 24 opaque colors" in prompt
    assert "never imitate existing games" in prompt
    assert "no turnaround sheet" in prompt
    assert "ONE complete uncropped subject" in prompt
    assert not CJK_RE.search(prompt)
    assert len(prompt) <= 1900
    assert brief.semantic_prompt and not CJK_RE.search(brief.semantic_prompt)
    assert brief.warnings


def test_background_asset_prompt_is_opaque_english_and_has_no_key() -> None:
    project = load_project()
    spec = project.spec("bg-immersive")
    brief = build_fallback_brief(project, spec, "原创潮汐遗迹水下场景")
    prompt = compose_generation_prompt(brief, spec, project)
    assert "Full-bleed opaque underwater scene" in prompt
    assert "#FF00FF" not in prompt
    assert "no turnaround sheet" in prompt
    assert "640x560" in prompt
    assert "max 48 opaque colors" in prompt
    assert "calm low-contrast center" in prompt
    assert not CJK_RE.search(prompt)


def test_judge_prompt_uses_current_brief_over_base_slot_conflict() -> None:
    project = load_project()
    spec = project.spec("fish-koi")
    brief = build_fallback_brief(project, spec, "a golden koi")
    brief.subject = "a luminous golden koi with long barbels"
    brief.concept = "a golden koi"
    prompt = build_judge_prompt(project, spec, brief)
    assert "Final objective for this run: a luminous golden koi with long barbels" in prompt
    assert "User concept: a golden koi" in prompt
    assert "the final objective below may reasonably override colors" in prompt
    assert "specific issues in English" in prompt
    assert not CJK_RE.search(prompt)


def test_non_english_llm_fields_never_leak_into_image_prompt() -> None:
    project = load_project()
    spec = project.spec("fish-clown")
    brief = build_fallback_brief(project, spec, "")
    brief.concept = "一只小丑鱼"
    brief.subject = "橙白小丑鱼，大眼睛"
    brief.semantic_prompt = "rounded orange and cream clownfish, large expressive eye, facing right"
    brief.palette_notes = "暖橙色与奶油白"
    brief.visual_notes = ["大眼睛", "清晰轮廓"]
    prompt = compose_generation_prompt(brief, spec, project)
    assert not CJK_RE.search(prompt)
    assert "rounded orange and cream clownfish" in prompt
    assert "a rounded cute clownfish" in prompt
    assert len(prompt) <= 2000


def test_brief_system_prompt_is_english_and_requires_english_json() -> None:
    project = load_project()
    prompt = build_brief_system_prompt(project, project.spec("fish-clown"))
    assert "LANGUAGE REQUIREMENT" in prompt
    assert "every string value" in prompt and "MUST be in English" in prompt
    assert "Return ONLY a valid JSON object" in prompt
    assert not CJK_RE.search(prompt)
