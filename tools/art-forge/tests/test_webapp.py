from __future__ import annotations

import io
import json
import shutil
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from art_forge.webapp import create_app, run_web_server
from art_forge.project import load_project
from art_forge.storage import write_json


pytestmark = pytest.mark.filterwarnings("ignore::DeprecationWarning")


@pytest.fixture
def web_root(tmp_path: Path) -> Path:
    source = Path(__file__).resolve().parents[1] / "configs"
    shutil.copytree(source, tmp_path / "configs")
    return tmp_path


def wait_for_job(client: TestClient, job_id: str, statuses: set[str], timeout: float = 10.0) -> dict:
    deadline = time.monotonic() + timeout
    last: dict = {}
    while time.monotonic() < deadline:
        response = client.get(f"/api/jobs/{job_id}")
        assert response.status_code == 200
        last = response.json()
        if last.get("status") in statuses:
            return last
        time.sleep(0.08)
    raise AssertionError(f"job {job_id} did not reach {statuses}; last={last}")


def form(asset: str = "fish-clown", provider: str = "mock", **overrides: str) -> dict[str, str]:
    values = {
        "asset": asset,
        "idea": "网页流水线测试",
        "provider": provider,
        "model": "",
        "candidates": "1",
        "min_valid": "1",
        "rounds": "1",
        "use_llm": "false",
        "use_rembg": "false",
        "auto_install": "false",
        "target": "",
        "reference_ids": "[]",
    }
    values.update(overrides)
    return values


def test_web_console_meta_and_static_files(web_root: Path) -> None:
    app = create_app(web_root)
    with TestClient(app) as client:
        meta = client.get("/api/meta")
        assert meta.status_code == 200
        payload = meta.json()
        assert len([item for item in payload["assets"] if not item["custom"]]) == 28
        assert any(item["id"] == "moark" for item in payload["providers"])
        assert {"fish", "life", "scenery", "food", "background", "background_layer"} <= {
            item["id"] for item in payload["categories"]
        }
        fish_clown = next(item for item in payload["assets"] if item["id"] == "fish-clown")
        assert fish_clown["category"] == "fish" and fish_clown["custom"] is False
        assert payload["preferred_provider"] == "moark"
        assert payload["llm"]["provider"] == "moark"
        assert payload["llm"]["model"]
        assert payload["llm"]["brief_model"]
        assert payload["llm"]["judge_model"]

        page = client.get("/")
        assert page.status_code == 200
        assert "Art Forge" in page.text
        assert 'id="run-form"' in page.text
        assert 'id="job-list"' in page.text
        assert 'id="candidate-grid"' in page.text
        assert 'id="model-trigger"' in page.text
        assert 'id="model-popover"' in page.text
        assert 'id="model-search"' in page.text
        assert 'id="asset-category-select"' in page.text
        assert 'id="asset-custom-fields"' in page.text
        assert 'id="sync-status"' in page.text
        assert 'id="attempt-meter"' in page.text
        assert 'id="apply-job-button"' in page.text
        assert 'id="candidate-count-note"' in page.text
        assert "<datalist" not in page.text
        assert client.get("/static/styles.css").status_code == 200
        assert client.get("/static/app.js").status_code == 200


def test_web_mock_job_auto_install_preview_and_validate(web_root: Path, tmp_path: Path) -> None:
    target = tmp_path / "installed"
    with TestClient(create_app(web_root)) as client:
        response = client.post(
            "/api/jobs",
            data=form(auto_install="true", target=str(target)),
        )
        assert response.status_code == 202
        queued = response.json()
        assert queued["status"] == "queued"
        job = wait_for_job(client, queued["id"], {"installed", "failed"})
        assert job["status"] == "installed"
        assert job["selected"] == "candidate-001"
        assert job["candidates"][0]["valid"] is True
        assert job["candidates"][0]["judge_image"].endswith("/judge.png")
        assert job["candidates"][0]["urls"]["preview"].startswith(f"/api/jobs/{job['id']}/file/")
        assert job["contact_sheet_url"]
        assert job["trace_url"] == f"/api/jobs/{job['id']}/trace"

        preview = client.get(job["candidates"][0]["urls"]["preview"])
        assert preview.status_code == 200
        assert preview.headers["content-type"].startswith("image/png")
        assert (target / "assets/art/fish/fish-clown.webp").is_file()
        assert (target / "manifest.json").is_file()

        validation = client.post("/api/validate-pack", json={"root": str(target)})
        assert validation.status_code == 200
        result = validation.json()
        assert result["valid"] is True
        assert result["asset_count"] == 1

        trace_response = client.get(job["trace_url"])
        assert trace_response.status_code == 200
        events = trace_response.json()["events"]
        steps = {event["step"] for event in events}
        assert {"job.start", "prompt.final", "provider.config", "image.generate", "image.process", "qa.program", "asset.approve", "asset.install"} <= steps
        assert all("request" in event and "response" in event for event in events)

        # Internal task metadata is not exposed by the generic file endpoint.
        assert client.get(f"/api/jobs/{job['id']}/file/job.json").status_code == 404


def test_web_manual_approve_then_install(web_root: Path, tmp_path: Path) -> None:
    target = tmp_path / "manual"
    with TestClient(create_app(web_root)) as client:
        queued = client.post("/api/jobs", data=form()).json()
        job = wait_for_job(client, queued["id"], {"awaiting_approval", "failed"})
        assert job["status"] == "awaiting_approval"
        assert job["recommended"] == "candidate-001"
        assert job["selected"] is None

        approved = client.post(f"/api/jobs/{job['id']}/approve", json={"candidate": "candidate-001"})
        assert approved.status_code == 200
        approved_job = approved.json()
        assert approved_job["status"] == "approved"
        assert approved_job["selected"] == "candidate-001"

        installed = client.post(f"/api/jobs/{job['id']}/install", json={"target": str(target)})
        assert installed.status_code == 200
        installed_job = installed.json()
        assert installed_job["status"] == "installed"
        assert Path(installed_job["installed"]["file"]).is_file()


def test_web_force_approve_salvages_rejected_candidate(web_root: Path, tmp_path: Path) -> None:
    project = load_project(web_root)
    job_id = "failed-salvage-job"
    job_dir = project.staging_dir / "jobs" / job_id
    candidate_dir = job_dir / "candidates" / "candidate-001"
    candidate_dir.mkdir(parents=True, exist_ok=True)
    Image.new("RGBA", (64 * 3, 40), "#ff9150").save(candidate_dir / "strip.webp", "WEBP", lossless=True)
    write_json(
        job_dir / "job.json",
        {
            "id": job_id,
            "status": "failed",
            "created_at": "2026-12-28T00:00:00+08:00",
            "asset": {"id": "fish-clown", "label": "小丑鱼", "role": "fish", "kind": "sprite", "cell": [64, 40], "frames": 3, "max_colors": 24, "transparent": True},
            "idea": "人工捞回接口测试",
            "provider": {"name": "mock", "model": "mock-shape-v1"},
            "request": {"provider": "mock", "model": "mock-shape-v1", "candidates": 1, "min_valid": 1, "rounds": 1},
            "candidates": [
                {
                    "id": "candidate-001",
                    "attempt": 1,
                    "status": "rejected",
                    "valid": False,
                    "score": 4.0,
                    "issues": ["coverage out of range"],
                    "strip": "candidates/candidate-001/strip.webp",
                }
            ],
            "valid_count": 0,
            "min_valid": 1,
            "recommended": None,
            "selected": None,
            "warnings": [],
        },
    )
    target = tmp_path / "salvage-pack"
    with TestClient(create_app(web_root)) as client:
        rejected = client.post(f"/api/jobs/{job_id}/approve", json={"candidate": "candidate-001"})
        assert rejected.status_code == 400 and "人工捞回" in rejected.json()["detail"]
        approved = client.post(f"/api/jobs/{job_id}/approve", json={"candidate": "candidate-001", "force": True})
        assert approved.status_code == 200
        payload = approved.json()
        assert payload["selected"] == "candidate-001" and payload["status"] == "approved"
        assert payload["manual_override"] is True and payload["approved_candidate"] == "candidate-001"
        installed = client.post(f"/api/jobs/{job_id}/install", json={"target": str(target)})
        assert installed.status_code == 200
        assert installed.json()["installed"]["manual_override"] is True
        assert (target / "assets/art/fish/fish-clown.webp").is_file()


def test_web_custom_asset_job_saves_catalog_and_installs(web_root: Path, tmp_path: Path) -> None:
    target = tmp_path / "custom-pack"
    data = form(
        idea="小巧的橘子鱼，橙色圆身、奶油腹部，面朝右",
        asset_mode="custom",
        asset="fish",
        asset_category="fish",
        asset_label="橘子鱼",
        asset_id_custom="fish-mandarin",
        asset_overrides='{"width": 48, "height": 32, "frames": 2, "max_colors": 20, "animation": "bob"}',
    )
    with TestClient(create_app(web_root)) as client:
        response = client.post("/api/jobs", data=data)
        assert response.status_code == 202
        queued = response.json()
        assert queued["asset"]["id"] == "fish-mandarin"
        job = wait_for_job(client, queued["id"], {"awaiting_approval", "failed"})
        assert job["status"] == "awaiting_approval"
        assert job["asset"]["cell"] == [48, 32] and job["asset"]["frames"] == 2
        assert job["request"]["asset_mode"] == "custom"

        saved = json.loads((web_root / "configs" / "user_assets.json").read_text(encoding="utf-8"))
        saved_spec = next(item for item in saved["assets"] if item["id"] == "fish-mandarin")
        assert saved_spec["label"] == "橘子鱼"
        assert saved_spec["cell"] == [48, 32] and saved_spec["animation"] == "bob"

        meta = client.get("/api/meta").json()
        custom = next(item for item in meta["assets"] if item["id"] == "fish-mandarin")
        assert custom["custom"] is True and custom["category"] == "fish"

        approved = client.post(f"/api/jobs/{job['id']}/approve", json={"candidate": "candidate-001"})
        assert approved.status_code == 200
        installed = client.post(f"/api/jobs/{job['id']}/install", json={"target": str(target)})
        assert installed.status_code == 200
        assert (target / "assets/art/fish/fish-mandarin.webp").is_file()
        manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
        assert any(item["id"] == "fish-mandarin" and item["frames"] == 2 for item in manifest["assets"])


def test_web_rejects_moark_without_key_before_creating_job(web_root: Path, monkeypatch) -> None:
    monkeypatch.delenv("MOARK_API_KEY", raising=False)
    with TestClient(create_app(web_root)) as client:
        response = client.post("/api/jobs", data=form(provider="moark"))
        assert response.status_code == 400
        assert "MOARK_API_KEY" in response.json()["detail"]
        assert client.get("/api/jobs").json()["jobs"] == []


def test_web_upload_reference_and_rerun(web_root: Path) -> None:
    buffer = io.BytesIO()
    Image.new("RGB", (24, 24), "#43d5c1").save(buffer, format="PNG")
    png = buffer.getvalue()
    with TestClient(create_app(web_root)) as client:
        response = client.post(
            "/api/jobs",
            data=form(idea="带上传参考图的任务"),
            files={"uploads": ("my-ref.png", png, "image/png")},
        )
        assert response.status_code == 202
        job = wait_for_job(client, response.json()["id"], {"awaiting_approval", "failed"})
        assert job["status"] == "awaiting_approval"
        assert len(job["references"]) == 1
        uploaded = Path(job["references"][0])
        assert uploaded.is_file() and uploaded.parent.name == "references"

        rerun = client.post(f"/api/jobs/{job['id']}/rerun")
        assert rerun.status_code == 202
        new_job = rerun.json()
        assert new_job["id"] != job["id"]
        assert new_job["status"] == "queued"
        finished = wait_for_job(client, new_job["id"], {"awaiting_approval", "failed"})
        assert finished["status"] == "awaiting_approval"
        assert finished["idea"] == "带上传参考图的任务"
        assert len(finished["references"]) == 1 and Path(finished["references"][0]).is_file()


def test_web_server_refuses_non_loopback_host(web_root: Path) -> None:
    with pytest.raises(ValueError, match="仅允许监听本机"):
        run_web_server(web_root, host="0.0.0.0", port=8765, open_browser=False)


def test_web_marks_orphaned_running_jobs_as_interrupted_on_restart(web_root: Path) -> None:
    project = load_project(web_root)
    job_id = "stale-running-job"
    job_dir = project.staging_dir / "jobs" / job_id
    write_json(
        job_dir / "job.json",
        {
            "id": job_id,
            "status": "running",
            "created_at": "2026-12-27T00:00:00+08:00",
            "asset": {"id": "fish-clown", "label": "小丑鱼", "cell": [64, 40], "frames": 3},
            "idea": "stale",
            "provider": {"name": "moark", "model": "flux-3-image-klein"},
            "candidates": [],
        },
    )
    with TestClient(create_app(web_root)) as client:
        job = client.get(f"/api/jobs/{job_id}").json()
        assert job["status"] == "failed"
        assert "再次生成" in job["error"]
        trace = client.get(f"/api/jobs/{job_id}/trace").json()["events"]
        assert any(event["step"] == "job.interrupted" for event in trace)

