from __future__ import annotations

import re

from .models import AssetBrief, AssetSpec, ProjectConfig


DEFAULT_NEGATIVE_PROMPT = (
    "3D render, photorealistic, smooth gradient, airbrush, soft glow, bloom, lens flare, "
    "motion blur, depth of field, anti-aliasing, semi-transparent pixels, blurry edges, "
    "film grain, high-frequency noise, tiny pixel confetti, muddy colors, pure black heavy outline, "
    "dark abyss, horror, glass tank, UI, HUD, text, letters, numbers, logo, watermark, signature, "
    "grid lines, checkerboard background, multiple unrelated characters, extra limbs, missing limbs, "
    "deformed anatomy, cropped silhouette, subject touching canvas edge, existing game character, existing IP, copied composition"
)

DEFAULT_STYLE_EN = {
    "summary": "Bright, airy handcrafted 16-bit underwater pixel art with saturated teal water, warm sand and coral accents, three-layer depth, rounded cute original characters and clean readable silhouettes.",
    "light": "One consistent key light from the upper left; a single clean shadow mass on the lower right with a subtle hue shift.",
    "outline": "A one-art-pixel dark outline in deep brown, deep teal or indigo, never pure black; two to three pixels for large architecture.",
    "texture": "Deliberate 2 to 4 pixel clusters with ordered dithering and restrained value steps; no high-frequency noise, soft glow or painterly texture.",
    "originality": "Fully original design; never imitate an existing game, character, anime, film or brand.",
}

DEFAULT_PALETTE_EN = (
    "Teal/blue dominant; warm sand, gold, coral and violet accents; deep brown, teal or indigo outlines, never pure black."
)

DEFAULT_VISUAL_PRIORITIES = [
    "Bold readable silhouette; cute rounded shapes, large eyes, clear construction; no micro-detail.",
]

FALLBACK_SUBJECT_EN = {
    "reef-base": "an original foreground reef islet with a warm sand base, stepped blue rocks, a low stone arch, pink coral, purple tube coral, a starfish and pebbles",
    "clam": "a cute purple-pink heart-shaped scallop shell cradling a cream pearl, front three-quarter view with clean rounded contours",
    "pillar-west": "an original tall carved jade pillar with vertical flutes, gold bands, a cloud-pattern square capital and stepped stone base",
    "pillar-east": "an original shorter carved jade pillar with the same jade material, gold bands, cloud-pattern capital and stepped base",
    "dragon-gate": "an original small jade-and-gold Chinese-style gate archway with two posts, a gold lintel, upturned eaves and stylized cloud motifs",
    "seahorse": "a small orange seahorse with rounded belly, curled tail, short dorsal fin and large clear eye, facing right",
    "fish-clown": "a rounded cute clownfish with a warm orange body, two cream-white bands edged in dark brown, short rounded fins and a large bright eye, facing right",
    "fish-tangblue": "a rounded royal-blue tang with dark palette-shaped markings, bright yellow tail and pectoral fins and a large bright eye, facing right",
    "fish-tangyellow": "a rounded lemon-yellow tang with tall dorsal and anal fins, soft cream fine stripes, a small mouth and a large round eye, facing right",
    "fish-puffer": "a chubby golden pufferfish with a cream belly, sparse dark spots, large eye, small mouth and short round tail, facing right",
    "fish-angel": "a rounded teal angelfish with tall dorsal and pelvic fins, cream belly, two deep teal vertical bars, small yellow spots and a large eye, facing right",
    "fish-koi-fry": "a tiny orange-and-white koi fry with rounded body, short fins and big eye, facing right",
    "fish-koi": "a red-and-white koi with a white body, vermilion patches on head and back, two short barbels, rounded fins and a large eye, facing right",
    "fish-koi-gold": "a golden koi with luminous gold scales, vermilion dorsal and back patches, two small horn buds, long barbels and a large eye, facing right",
    "dragon": "an original guardian dragon portrait with an elongated serpentine head, horn details, whiskers and expressive eyes, complete side profile",
    "turtle-green": "a cute green sea turtle with a rounded patterned shell, flippers and large bright eye",
    "turtle-amber": "a cute amber-shelled sea turtle with a rounded patterned shell, flippers and large bright eye",
    "octo-coral": "a small rounded coral-pink octopus with curling tentacles and large bright eyes",
    "octo-violet": "a small rounded violet octopus with curling tentacles and large bright eyes",
    "octo-jade": "a small rounded jade-green octopus with curling tentacles and large bright eyes",
    "swimmer-blue": "an original chibi underwater swimmer resident with blue hair, a simple diving outfit and a friendly expression",
    "swimmer-sun": "an original chibi underwater swimmer resident with warm orange hair, a simple diving outfit and a friendly expression",
    "swimmer-rose": "an original chibi underwater swimmer resident with rose-pink hair, a simple diving outfit and a friendly expression",
    "swimmer-whale": "an original chibi whale-tail maid character with blue hair, a white frilled headpiece, navy dress and whale tail, facing right",
    "food-pellet": "a single amber-gold pixel-art fish food pellet with dark brown outline, cream highlight and warm shadow",
    "bg-immersive": "an original bright underwater scene with shallow water light bands, stepped hard-edged sunbeams, distant blue cliffs framing open central water, layered rock terraces and a warm sandy foreground",
    "bg-cliffs-far": "a transparent background layer of distant low-contrast blue cliffs and far rock pillars framing open central water",
    "bg-ruins-mid": "a transparent midground layer of layered blue rock terraces and low sunken ruins framing a clear central water area",
}

ROLE_SUBJECT_EN = {
    "fish": "an original rounded, appealing fish character with a bold readable silhouette, large expressive eye, compact body and clean fins, facing right in a relaxed gliding pose",
    "life": "an original rounded underwater creature or resident character with a bold readable silhouette, complete anatomy and expressive face",
    "scenery": "an original underwater scenery prop or structure with a clear silhouette, readable materials and complete construction",
    "food": "a small original pixel-art fish food pellet icon with a simple clear silhouette",
    "background": "an original bright underwater environment with strong depth layering and a calm open central water area",
    "other": "an original game-ready pixel-art subject with a clear silhouette and complete form",
}

_CJK_RE = re.compile(r"[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]")


def _is_english_text(value: str) -> bool:
    return bool(value.strip()) and not _CJK_RE.search(value)


def _english_or(value: str | None, fallback: str) -> str:
    text = str(value or "").strip()
    return text if _is_english_text(text) else fallback


def _english_list(values: list[str] | None, fallback: list[str]) -> list[str]:
    cleaned = [item.strip() for item in (values or []) if _is_english_text(str(item or ""))]
    return cleaned or list(fallback)


def _join(items: list[str], fallback: str) -> str:
    cleaned = [item.strip().rstrip(" .;:,") for item in items if item.strip()]
    return ". ".join(cleaned) if cleaned else fallback


def _clip_text(value: str, limit: int) -> str:
    text = " ".join(value.split())
    if len(text) <= limit:
        return text
    clipped = text[:limit]
    if " " in clipped:
        clipped = clipped.rsplit(" ", 1)[0]
    return clipped.rstrip(" ,;.") + "."


def _style_value(project: ProjectConfig, key: str) -> str:
    return _english_or(project.style_en.get(key), DEFAULT_STYLE_EN[key])


def fallback_subject_en(spec: AssetSpec) -> str:
    return FALLBACK_SUBJECT_EN.get(spec.id) or ROLE_SUBJECT_EN.get(spec.role, ROLE_SUBJECT_EN["other"])


def _background_rule(spec: AssetSpec, brief: AssetBrief) -> str:
    if spec.transparent:
        return (
            "Flat pure magenta #FF00FF chroma-key background; generous margin, no edge contact, ground, cast shadow, "
            "gradient, border, extra character or magenta inside the subject."
        )
    if spec.kind in {"background", "layer"}:
        return (
            "Full-bleed opaque underwater scene; no transparent areas, frame, border, text, UI or HUD; calm low-contrast center."
        )
    return _english_or(
        brief.background_notes,
        "Clean complete background; no text, border, UI, extra characters or cropped elements.",
    )


def build_fallback_brief(project: ProjectConfig, spec: AssetSpec, idea: str) -> AssetBrief:
    raw_idea = idea.strip()
    english_idea = raw_idea if _is_english_text(raw_idea) else ""
    subject_en = fallback_subject_en(spec)
    background_note = (
        "Isolate the complete subject on a perfectly flat pure magenta #FF00FF chroma-key background with generous margin on every side, "
        "no ground plane and no cast shadow; keep magenta out of the subject."
        if spec.transparent
        else "Full-bleed opaque underwater environment with no transparent areas, window frame, text, UI or HUD; keep the center calm for gameplay."
    )
    semantic = f"{english_idea}. {subject_en}" if english_idea else subject_en
    warnings: list[str] = []
    if raw_idea and not english_idea:
        warnings.append("未启用或未完成 LLM 翻译，中文想法未写入英文图像提示词；当前使用分类的英文模板。")
    return AssetBrief(
        asset_id=spec.id,
        concept=english_idea or f"Original pixel-art design for {spec.id}, following the project art direction.",
        subject=subject_en,
        visual_notes=list(DEFAULT_VISUAL_PRIORITIES),
        style_notes=[_style_value(project, key) for key in ("summary", "light", "outline", "texture", "originality")],
        palette_notes=DEFAULT_PALETTE_EN,
        background_notes=background_note,
        semantic_prompt=semantic,
        negative_prompt=DEFAULT_NEGATIVE_PROMPT,
        judge_focus=[
            "The subject is complete, single and not cropped by the canvas edge.",
            "The silhouette, eye and core structures remain readable at the target sprite size.",
            "Pixel clusters are hard-edged and palette-limited, with no soft glow, blur, realistic texture or text.",
            "The palette matches the bright teal plus warm accent direction and contains no existing IP design.",
        ],
        warnings=warnings,
    )


def compose_generation_prompt(brief: AssetBrief, spec: AssetSpec, project: ProjectConfig) -> str:
    subject_en = fallback_subject_en(spec)
    subject = _clip_text(_english_or(brief.subject, subject_en), 180)
    semantic = _clip_text(_english_or(brief.semantic_prompt, subject), 240)
    palette = _clip_text(_english_or(brief.palette_notes, DEFAULT_PALETTE_EN), 130)
    background_rule = _background_rule(spec, brief)
    style = {key: _style_value(project, key) for key in ("summary", "light", "outline", "texture", "originality")}
    semantic_line = f"\nArt direction: {semantic}" if semantic.lower() != subject.lower() else ""

    return f"""Create ONE production-ready 16-bit pixel-art master illustration for the desktop aquarium game "{project.slug}".

TARGET: {spec.id} | {spec.role}/{spec.kind} | {spec.width}x{spec.height} logical px | {spec.frames} frames (ONE neutral pose) | max {spec.max_colors} opaque colors | {spec.processing}, {spec.alignment} aligned.

BRIEF
Subject: {subject}{semantic_line}
Palette: {palette}

ART DIRECTION
{style['summary']} {style['light']} {style['outline']} {style['texture']} {style['originality']}

OUTPUT RULES
- {background_rule}
- Readability and craft: bold silhouette, large simple forms for the {spec.width}x{spec.height} grid; hard-edged hand-painted pixel art, 2-4 px clusters, ordered dithering, 4-6 value steps; no anti-aliasing, soft gradients, bloom, bokeh, grain or dense noise.
- ONE complete uncropped subject; no turnaround sheet, sprite strip, collage, border, arrows, numbering, labels, text, logo, watermark, signature, UI, HUD, frame or existing IP.
"""


def build_brief_system_prompt(project: ProjectConfig, spec: AssetSpec) -> str:
    return f"""You are the senior art director and pixel-art concept designer for the desktop aquarium game "{project.slug}". Write a production-ready brief that a modern image generation model (FLUX / SDXL class) can execute in a single image.

Your task:
1. Interpret the user's idea (it may be written in Chinese) and any attached reference images, and distill them into one original creature, prop or scene design.
2. Translate and refine the intent into precise, vivid, professional English art direction: silhouette, anatomy or structure, pose, expression, materials, palette, lighting, composition and pixel-art craft.
3. Provide concise negative constraints and QA focus points.

Hard constraints:
- Asset id: {spec.id}; final sprite grid: {spec.width} x {spec.height}; runtime frames: {spec.frames}; maximum opaque colors: {spec.max_colors}.
- Transparent assets are isolated on a flat pure magenta #FF00FF chroma-key background for automated matting; full scenes are opaque.
- Use reference images only for palette, lighting, pixel craft, depth and shape language. Never copy a specific game, character, logo, composition or landmark.
- Do not ask the image model to output an exact {spec.width} x {spec.height} pixel file or a multi-frame sprite strip. This brief produces ONE high-resolution concept master; pixelization and animation frames are handled by code later.
- One subject only, complete and uncropped, centered with generous margin. No UI, text, watermark, border or extra characters.
- Keep fields concise: concept and subject one line each; semantic_prompt one to two precise sentences (max 45 words); visual_notes at most 4 short items; palette_notes one sentence.
- LANGUAGE REQUIREMENT: every string value in the returned JSON MUST be in English. Do not include Chinese characters, pinyin or Chinese punctuation anywhere. Translate the user's idea into natural English art direction.
- Return ONLY a valid JSON object with exactly these keys: concept, subject, visual_notes (string[]), style_notes (string[]), palette_notes, background_notes, semantic_prompt, negative_prompt, judge_focus (string[]).
"""


def build_judge_prompt(project: ProjectConfig, spec: AssetSpec, brief: AssetBrief) -> str:
    subject_en = _english_or(brief.subject, fallback_subject_en(spec))
    concept = _english_or(brief.concept, f"Original {spec.role} asset")
    style_summary = _style_value(project, "summary")
    if spec.transparent:
        subject_rule = "exactly one subject, complete, centered and not touching any edge"
        background_rule = "flat uniform chroma-key background with no cast shadow, extra character or text"
    else:
        subject_rule = "one complete underwater background with no window frame or border"
        background_rule = "full-bleed opaque image with a calm central area and no text, HUD or frame"
    return f"""You are the automated art quality reviewer for the pixel-art desktop aquarium game "{project.slug}". Review the attached single-subject candidate master for asset `{spec.id}` and decide whether it is ready to enter the automated pixelization pipeline.

Base asset role (use only for size, subject type and baseline constraints; the final objective below may reasonably override colors, morphology and theme): {fallback_subject_en(spec)}
Final objective for this run: {subject_en}
User concept: {concept}
Target style: {style_summary}

Hard requirements:
- {subject_rule};
- {background_rule};
- Clear readable silhouette, complete eye and key structures; bright teal palette with warm accents; hard pixel clusters; no soft glow, blur, realistic texture or dense noise;
- No copied character, composition or landmark from an existing game or IP.

Return ONLY JSON: {{"accepted": true/false, "score": number from 0 to 10, "issues": ["specific issues in English"], "strengths": ["specific strengths in English"]}}.
"""
