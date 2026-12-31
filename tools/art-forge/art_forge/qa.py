from __future__ import annotations

from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .models import AssetSpec, ProjectConfig


def _components(mask: np.ndarray) -> list[int]:
    h, w = mask.shape
    visited = np.zeros((h, w), dtype=bool)
    sizes: list[int] = []
    for y in range(h):
        for x in range(w):
            if not mask[y, x] or visited[y, x]:
                continue
            visited[y, x] = True
            queue: deque[tuple[int, int]] = deque([(y, x)])
            size = 0
            while queue:
                cy, cx = queue.popleft()
                size += 1
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        queue.append((ny, nx))
            sizes.append(size)
    return sorted(sizes, reverse=True)


def validate_strip(strip_path: Path, spec: AssetSpec, project: ProjectConfig, processing: dict[str, Any]) -> dict[str, Any]:
    issues: list[str] = []
    image = Image.open(strip_path).convert("RGBA")
    expected_size = (spec.width * spec.frames, spec.height)
    if image.size != expected_size:
        issues.append(f"尺寸应为 {expected_size[0]}×{expected_size[1]}，实际 {image.width}×{image.height}")
    arr = np.asarray(image, dtype=np.uint8)
    alpha_values = np.unique(arr[..., 3]).tolist()
    if any(value not in {0, 255} for value in alpha_values):
        issues.append(f"alpha 不是二值: {alpha_values}")
    file_bytes = strip_path.stat().st_size
    if file_bytes > project.max_installed_bytes:
        issues.append(f"文件 {file_bytes} bytes 超过 {project.max_installed_bytes} bytes 预算")

    frames = []
    if image.width == expected_size[0] and image.height == expected_size[1]:
        for index in range(spec.frames):
            frames.append(arr[:, index * spec.width : (index + 1) * spec.width, :])
    else:
        frames = [arr]

    frame_metrics: list[dict[str, Any]] = []
    total_colors: set[tuple[int, int, int]] = set()
    for index, frame in enumerate(frames):
        opaque = frame[..., 3] == 255
        coverage = float(opaque.mean())
        if coverage <= 0:
            issues.append(f"第 {index} 帧为空")
        if coverage < spec.min_coverage - 1e-4 or coverage > spec.max_coverage + 1e-4:
            issues.append(
                f"第 {index} 帧不透明占比 {coverage:.3f} 超出 {spec.min_coverage:.3f}–{spec.max_coverage:.3f}"
            )
        if spec.transparent and spec.corners_transparent:
            corners = [frame[0, 0, 3], frame[0, -1, 3], frame[-1, 0, 3], frame[-1, -1, 3]]
            if any(int(v) != 0 for v in corners):
                issues.append(f"第 {index} 帧四角未完全透明: {corners}")
        if not spec.transparent and not np.all(opaque):
            issues.append(f"第 {index} 帧背景要求不透明，但存在透明像素")
        ys, xs = np.where(opaque)
        if len(xs):
            bbox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
            bbox_w, bbox_h = bbox[2] - bbox[0], bbox[3] - bbox[1]
            center = [round((bbox[0] + bbox[2]) / 2, 2), round((bbox[1] + bbox[3]) / 2, 2)]
            colors = np.unique(frame[..., :3][opaque].reshape(-1, 3), axis=0)
            total_colors.update(map(tuple, colors.tolist()))
            comps = _components(opaque) if spec.transparent and spec.processing == "fit_subject" else []
            share = round(comps[0] / max(1, sum(comps)), 4) if comps else 1.0
            if spec.transparent and spec.kind == "sprite" and len([c for c in comps if c >= 3]) > 5:
                issues.append(f"第 {index} 帧存在过多分离像素块: {len(comps)}")
            if spec.transparent and spec.kind == "sprite" and share < 0.72:
                issues.append(f"第 {index} 帧最大连通域只占 {share:.2f}，疑似主体破碎")
            frame_metrics.append(
                {
                    "coverage": round(coverage, 4),
                    "bbox": bbox,
                    "bbox_size": [bbox_w, bbox_h],
                    "center": center,
                    "colors": len(colors),
                    "components": len(comps),
                    "largest_component_share": share,
                }
            )

    if len(total_colors) > spec.max_colors:
        issues.append(f"不透明色数 {len(total_colors)} 超过上限 {spec.max_colors}")

    if len(frame_metrics) > 1 and spec.transparent and spec.kind == "sprite":
        base = frame_metrics[-1]
        max_center_drift = max(3.0, max(spec.width, spec.height) * 0.06)
        max_size_drift = max(4.0, max(spec.width, spec.height) * 0.08)
        for index, metric in enumerate(frame_metrics):
            center_drift = max(abs(metric["center"][0] - base["center"][0]), abs(metric["center"][1] - base["center"][1]))
            size_drift = max(abs(metric["bbox_size"][0] - base["bbox_size"][0]), abs(metric["bbox_size"][1] - base["bbox_size"][1]))
            if center_drift > max_center_drift:
                issues.append(f"第 {index} 帧中心漂移 {center_drift:.1f}px 超过 {max_center_drift:.1f}px")
            if size_drift > max_size_drift:
                issues.append(f"第 {index} 帧轮廓尺寸漂移 {size_drift}px 超过 {max_size_drift:.1f}px")

    if processing.get("source_touch_edge") and spec.transparent:
        issues.append("源图主体疑似触及画布边缘或背景未清理干净")

    return {
        "valid": not issues,
        "issues": issues,
        "metrics": {
            "expected_size": list(expected_size),
            "actual_size": [image.width, image.height],
            "alpha_values": alpha_values,
            "file_bytes": file_bytes,
            "opaque_colors": len(total_colors),
            "frames": frame_metrics,
            "cutout": processing.get("cutout", {}),
            "palette": processing.get("palette", {}),
            "source_touch_edge": bool(processing.get("source_touch_edge", False)),
        },
    }

