from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Optional

import typer
from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from . import __version__
from .models import ProjectConfig
from .project import ensure_workspace, load_project
from .service import (
    approve_candidate,
    get_job,
    install_job,
    list_jobs,
    load_and_doctor,
    run_pipeline,
    validate_pack,
)
from .storage import read_json


app = typer.Typer(name="art-forge", add_completion=False, no_args_is_help=True)
console = Console()


def _project(root: Optional[Path]) -> ProjectConfig:
    return load_project(root)


def _job_table(project: ProjectConfig) -> Table:
    table = Table(title="Art Forge Jobs", show_lines=False)
    table.add_column("Job", style="cyan", no_wrap=True)
    table.add_column("Asset", style="green")
    table.add_column("Provider")
    table.add_column("Status")
    table.add_column("Valid", justify="right")
    table.add_column("Selected", style="yellow")
    for job in list_jobs(project):
        table.add_row(
            job["id"],
            job["asset"]["id"],
            str(job.get("provider", {}).get("name", "-")),
            str(job.get("status", "-")),
            f"{job.get('valid_count', 0)}/{len(job.get('candidates') or [])}",
            str(job.get("selected") or "-"),
        )
    return table


def _print_job_result(project: ProjectConfig, job: dict) -> None:
    directory = project.staging_dir / "jobs" / job["id"]
    table = Table(title=f"{job['asset']['id']} · {job.get('provider', {}).get('name', '-')}")
    table.add_column("Candidate", style="cyan")
    table.add_column("Status")
    table.add_column("Score", justify="right")
    table.add_column("QA", justify="center")
    table.add_column("Issues")
    for candidate in job.get("candidates", []):
        issues = candidate.get("issues") or []
        first = issues[0] if issues else ""
        table.add_row(
            candidate["id"],
            str(candidate.get("status", "-")),
            f"{float(candidate.get('score', 0)):.1f}",
            "PASS" if candidate.get("valid") else "FAIL",
            str(first)[:88],
        )
    console.print(table)
    console.print(f"Job dir: [cyan]{directory}[/cyan]")
    if job.get("contact_sheet"):
        console.print(f"Contact sheet: [cyan]{directory / job['contact_sheet']}[/cyan]")
    if job.get("recommended"):
        console.print(f"Recommended: [green]{job['recommended']}[/green]")
    if job.get("selected"):
        console.print(f"Selected: [yellow]{job['selected']}[/yellow]")
    if job.get("install"):
        console.print(f"Installed: [green]{job['install']['file']}[/green]")
    for warning in job.get("warnings", [])[-6:]:
        console.print(f"[yellow]warning[/yellow] {warning}")


@app.callback()
def callback() -> None:
    """Zero-manual-retouch AI pixel-art pipeline for Lantern Tide."""


@app.command("doctor")
def doctor(
    project_root: Optional[Path] = typer.Option(None, "--project-root", help="Python 生成工程根目录"),
) -> None:
    """检查规格、色板、目标目录和可选 API 配置。"""
    _, checks = load_and_doctor(project_root)
    table = Table(title=f"Art Forge {__version__} · Doctor")
    table.add_column("Check", style="cyan")
    table.add_column("State")
    table.add_column("Detail")
    for check in checks:
        table.add_row(
            str(check["name"]),
            "[green]ready[/green]" if check.get("ok") else "[yellow]optional[/yellow]",
            str(check.get("detail", "")),
        )
    console.print(table)


@app.command("assets")
def assets_command(
    json_output: bool = typer.Option(False, "--json", help="输出 JSON 规格"),
    limit: Optional[int] = typer.Option(None, "--limit", help="只显示部分资产"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """列出所有可按当前项目规格生成的资产。"""
    project = _project(project_root)
    rows = []
    for spec in project.specs.values():
        rows.append(
            {
                "id": spec.id,
                "label": spec.label,
                "role": spec.role,
                "kind": spec.kind,
                "cell": [spec.width, spec.height],
                "frames": spec.frames,
                "max_colors": spec.max_colors,
                "transparent": spec.transparent,
                "animation": spec.animation,
                "subject": spec.subject,
            }
        )
    if limit is not None:
        rows = rows[: max(0, limit)]
    if json_output:
        console.print_json(json.dumps(rows, ensure_ascii=False))
        return
    table = Table(title=f"Lantern Tide Asset Specs ({len(rows)}/{len(project.specs)})")
    table.add_column("id", style="cyan", no_wrap=True)
    table.add_column("Label")
    table.add_column("Role")
    table.add_column("Cell")
    table.add_column("Frames", justify="right")
    table.add_column("Colors", justify="right")
    table.add_column("Animation")
    for row in rows:
        table.add_row(
            row["id"],
            row["label"],
            row["role"],
            f"{row['cell'][0]}×{row['cell'][1]}",
            str(row["frames"]),
            str(row["max_colors"]),
            str(row["animation"]),
        )
    console.print(table)


@app.command("models")
def models_command(
    provider: Optional[str] = typer.Option(None, "--provider", "-p", help="只看某个 provider"),
    json_output: bool = typer.Option(False, "--json", help="输出 JSON"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """列出可用于素材生成的云端模型与模型别名。"""
    project = _project(project_root)
    raw = read_json(project.root / "configs" / "models.json", {"providers": [], "llm_providers": []})
    providers = [
        *[{**item, "kind": "image"} for item in raw.get("providers", [])],
        *[{**item, "kind": "llm"} for item in raw.get("llm_providers", [])],
    ]
    if provider:
        providers = [item for item in providers if item.get("id") == provider]
    if json_output:
        console.print_json(json.dumps(providers, ensure_ascii=False))
        return
    table = Table(title="Art Forge Providers & Models")
    table.add_column("Kind", style="yellow", no_wrap=True)
    table.add_column("Provider", style="cyan", no_wrap=True)
    table.add_column("Env")
    table.add_column("Default model")
    table.add_column("Available models / aliases")
    for item in providers:
        models = item.get("models") or []
        rendered = "\n".join(
            f"{model['id']}  ({', '.join(model.get('aliases', [])) or '-'}) · {model.get('recommended_for', '')}"
            for model in models
        ) or "-"
        table.add_row(
            str(item.get("kind") or "-"),
            str(item["id"]),
            str(item.get("api_key_env") or "-"),
            str(item.get("default_model") or "-"),
            rendered,
        )
    console.print(table)


@app.command("run")
def run_command(
    asset: str = typer.Option(..., "--asset", "-a", help="资产 id，如 fish-clown 或 bg-immersive"),
    idea: str = typer.Option("", "--idea", "-i", help="物种或场景想法"),
    reference: list[Path] = typer.Option([], "--ref", "-r", help="参考图，可重复传多个"),
    provider: Optional[str] = typer.Option(None, "--provider", "-p", help="mock | moark | fal-flux | replicate"),
    model: Optional[str] = typer.Option(None, "--model", help="覆盖 provider 的模型名"),
    candidates: int = typer.Option(4, "--candidates", help="每轮候选数"),
    min_valid: int = typer.Option(2, "--min-valid", help="保留多少张有效候选后停止"),
    rounds: int = typer.Option(3, "--rounds", help="最多自动重试轮数"),
    seed: Optional[int] = typer.Option(None, "--seed", help="基础随机种子；未传则随机"),
    no_llm: bool = typer.Option(False, "--no-llm", help="不调用 LLM，直接用项目模板构造提示词"),
    rembg: bool = typer.Option(False, "--rembg", help="强制使用可选 rembg 抠图"),
    auto_install: bool = typer.Option(False, "--auto-install", help="自动安装通过质检的推荐候选"),
    allow_mock_install: bool = typer.Option(False, "--allow-mock-install", help="允许把 mock 占位图自动安装到默认 v4 目录"),
    target: Optional[Path] = typer.Option(None, "--target", help="安装目标根目录；默认 src/assets/art/v4"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """生成候选、自动处理、自动质检并在不达标时重试。"""
    project = _project(project_root)
    ensure_workspace(project)
    effective_provider = (provider or os.environ.get("ART_FORGE_PROVIDER") or "mock").strip().lower()
    if auto_install and effective_provider in {"mock", "dry-run", "dryrun"} and target is None and not allow_mock_install:
        console.print(
            "[red]拒绝：mock 是占位素材，不能自动安装到默认 v4 目录。[/red]\n"
            "请用 --target 指向临时目录，或显式加 --allow-mock-install。"
        )
        raise typer.Exit(code=1)
    console.print(
        Panel(
            f"[bold]{asset}[/bold] · provider [cyan]{effective_provider}[/cyan] · "
            f"up to {candidates}×{rounds} candidates\n"
            f"target [cyan]{target or project.default_target}[/cyan]",
            title="Art Forge Run",
        )
    )
    job = run_pipeline(
        project,
        asset_id=asset,
        idea=idea,
        references=reference,
        provider_name=provider,
        model=model,
        candidates_per_round=candidates,
        min_valid=min_valid,
        max_rounds=rounds,
        use_llm=not no_llm,
        use_rembg=rembg,
        base_seed=seed,
        auto_install=auto_install,
        target=target,
    )
    _print_job_result(project, job)
    if not job.get("recommended"):
        raise typer.Exit(code=2)


@app.command("jobs")
def jobs_command(
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """列出 staging 中的生成任务。"""
    console.print(_job_table(_project(project_root)))


@app.command("show")
def show_command(
    job_ref: str = typer.Argument(..., help="job id 或 job 目录"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """显示任务候选和校验结果。"""
    project = _project(project_root)
    _, job = get_job(project, job_ref)
    _print_job_result(project, job)


@app.command("approve")
def approve_command(
    job_ref: str = typer.Argument(..., help="job id 或 job 目录"),
    candidate: Optional[str] = typer.Argument(None, help="候选 id 或 1-based 序号；省略则选 recommended"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """由用户只做审美选择；只有通过自动质检的候选可被批准。"""
    project = _project(project_root)
    _, job = get_job(project, job_ref)
    chosen = candidate or job.get("recommended")
    if not chosen:
        console.print("[red]该 job 没有推荐候选，无法批准。[/red]")
        raise typer.Exit(code=1)
    updated, selected = approve_candidate(project, job_ref, str(chosen))
    console.print(
        f"[green]Approved[/green] {updated['asset']['id']} ← {selected['id']} "
        f"(score {float(selected.get('score', 0)):.1f})"
    )


@app.command("install")
def install_command(
    job_ref: str = typer.Argument(..., help="已批准的 job id 或 job 目录"),
    target: Optional[Path] = typer.Option(None, "--target", help="目标资源根目录"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """把已批准候选原子安装为 WebP，并合并进 v4 manifest。"""
    project = _project(project_root)
    record = install_job(project, job_ref, target=target)
    console.print(f"[green]Installed[/green] {record['asset_id']} → {record['file']}")
    console.print(f"Manifest: [cyan]{record['manifest']}[/cyan]")


@app.command("validate-pack")
def validate_pack_command(
    root: Optional[Path] = typer.Option(None, "--root", help="待校验资源根目录，默认项目 target"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """对已安装的 v4 资产重新执行尺寸、alpha、色数和体积机检。"""
    project = _project(project_root)
    pack_root = (root or project.default_target).expanduser().resolve()
    result = validate_pack(project, pack_root)
    table = Table(title=f"Validate {result.get('pack') or 'pack'} @ {pack_root}")
    table.add_column("Asset", style="cyan")
    table.add_column("State")
    table.add_column("Size")
    table.add_column("Bytes", justify="right")
    table.add_column("Colors", justify="right")
    table.add_column("Issues")
    for item in result.get("assets", []):
        size = item.get("size")
        table.add_row(
            str(item.get("id") or "-"),
            "[green]pass[/green]" if item.get("valid") else "[red]fail[/red]",
            f"{size[0]}×{size[1]}" if size else "-",
            str(item.get("bytes") if item.get("bytes") is not None else "-"),
            str(item.get("colors") if item.get("colors") is not None else "-"),
            "; ".join(item.get("issues") or [])[:100],
        )
    console.print(table)
    if not result.get("valid"):
        for error in result.get("errors", []):
            console.print(f"[red]error[/red] {error}")
        raise typer.Exit(code=1)
    console.print(f"[green]✓ {result.get('asset_count', 0)} assets validated[/green]")


@app.command("web")
def web_command(
    host: str = typer.Option("127.0.0.1", "--host", help="监听地址；仅允许本机回环地址"),
    port: int = typer.Option(8765, "--port", help="监听端口"),
    no_open: bool = typer.Option(False, "--no-open", help="启动后不自动打开浏览器"),
    project_root: Optional[Path] = typer.Option(None, "--project-root"),
) -> None:
    """启动只在本机可访问的 Art Forge Web 控制台。"""
    if not (1024 <= port <= 65535):
        console.print("[red]端口必须在 1024 到 65535 之间。[/red]")
        raise typer.Exit(code=1)
    from .webapp import run_web_server

    display_host = "[::1]" if host == "::1" else host
    console.print(
        Panel(
            f"[bold]Art Forge Web[/bold]\n"
            f"地址: [cyan]http://{display_host}:{port}[/cyan]\n"
            "仅监听本机回环地址，不向局域网或公网开放。\n"
            "按 Ctrl+C 停止服务。",
            title="Local Web Console",
        )
    )
    try:
        run_web_server(project_root, host=host, port=port, open_browser=not no_open)
    except ValueError as exc:
        console.print(f"[red]{exc}[/red]")
        raise typer.Exit(code=1) from exc
    except KeyboardInterrupt:
        console.print("\n[yellow]Web 控制台已停止。[/yellow]")


def main() -> None:
    app()


if __name__ == "__main__":
    main()

