# Lantern Tide Art Forge

《潮汐窗》专用的零人工精修 AI 像素美术生产流水线。

它的目标不是“生成一张好看的图”，而是把你输入的**物种 + 想法 + 参考图**变成可直接进入项目 v4 资源包的确定产物：

```text
物种与想法 + 参考图
        ↓
视觉 LLM 生成结构化美术 brief 与 FLUX/SDXL 提示词
        ↓
云端生成多张高分辨率候选
        ↓
程序自动抠图 / 裁切 / 限色 / 像素化 / 二值 alpha / 拼帧 / QA
        ↓
视觉 LLM 自动审稿；不合格自动重试
        ↓
你只选一张（或 --auto-install 自动选推荐）
        ↓
安装为无损 WebP + 更新 v4 manifest
```

## 适合当前《潮汐窗》的部分

- 28 个资产规格：现有 25 个槽位按 2× 母版网格升级，另有 `bg-immersive`、`bg-cliffs-far`、`bg-ruins-mid` 三个背景槽位；
- 角色采用**一张高质量母图 + 程序合成帧**：鱼/居民自动生成 3 帧，海马/贝壳 2 帧；不要求图像模型一次画对齐的精灵条；
- 透明资产统一走 `#FF00FF` 提示 + 自动去底 + 二值 alpha，不依赖人工擦边；
- 所有颜色自动映射到 `configs/palette.json` 的潮汐母色板，并按槽位限制色数；
- 每个候选都自动执行尺寸、alpha、色数、连通域、覆盖率、帧间漂移、文件体积检查；
- 只有通过自动质检的候选才能被批准或自动安装；
- `mock` provider 可在无 API Key、无网络时跑通完整闭环，用于开发和测试，不会被伪装成真实 AI 成品。

## 快速开始

### 使用 conda 环境安装

项目默认使用已经创建好的 conda 环境 `desktop-fish-tank`。仓库内同时提供了 `requirements.txt`、`requirements-dev.txt` 和 `environment.yml`。

```bash
conda activate desktop-fish-tank
cd tools/art-forge
python -m pip install -r requirements-dev.txt
art-forge doctor
art-forge assets --limit 10
```

`requirements-dev.txt` 会同时读取 `requirements.txt`；后者固定了运行依赖，并通过 `-e .` 以可编辑模式安装本项目。只需要运行、不跑测试时改用：

```bash
python -m pip install -r requirements.txt
```

如果还需要重建环境：

```bash
conda env create -f environment.yml
conda activate desktop-fish-tank
python -m pip install -r requirements-dev.txt
```

不依赖 console script 时也可以直接运行模块：

```bash
python -m art_forge web
```

### 启动本地 Web 控制台

```bash
art-forge web
```

命令会启动 `http://127.0.0.1:8765` 并自动打开浏览器。Web 控制台只监听本机回环地址，不向局域网或公网公开，也不需要 GitHub、Node.js 构建或单独的前端服务。

常用参数：

```bash
art-forge web --port 8765
art-forge web --no-open
```

Web 控制台可以直接完成这些操作：

- 先选素材分类，再选已有预设或新建素材，查看目标尺寸、帧数、色数和动画方式；
- 输入物种或场景想法，勾选内置参考图或上传本地 PNG / JPEG / WebP；
- 选择 Moark / fal / Replicate，并用模型名或别名切换 FLUX、MiniMax、Qwen、SDXL；
- 设置最多尝试张数（硬上限 5 张）和有效目标；达到有效目标或试满 5 张立即停止，另有 LLM 审稿、rembg 与自动安装开关；
- 后台线程执行 Moark 异步任务并轮询进度，页面每 2.5 秒自动刷新；
- 有进行中任务时每 2.5 秒自动同步，空闲时每 12 秒检查外部新任务；刷新会跳过未变化的队列/候选 DOM，不闪图、不丢 trace 展开状态，顶栏显示同步状态；
- 实时显示请求与执行步骤，可展开查看每步请求 URL、模型、prompt、size、seed、轮询状态、图像处理、QA 与审稿结果；
- 查看深浅底预览、候选评分、失败原因、联系表与原始/母图/帧条；
- 选择不同历史任务会自动回填左侧表单一次，重复点击不会覆盖正在编辑的内容；详情里的“填入表单”可随时重新回填；
- 失败的 rejected 候选如果已经产出帧条，可以在候选卡片上点“人工捞回并批准”，再手动安装；任务记录、安装记录、trace 和 manifest 都会标记 `manualOverride`，自动安装仍只接受通过自动质检的候选；
- 点击批准候选、安装到 v4 资源包、再次生成和整包校验。

Web 的安全边界：

- 仅允许监听 `127.0.0.1`、`localhost`、`::1`；
- API Key 只由后端从环境变量读取，不下发给浏览器；
- 上传参考图限制 20MB，并只接受 PNG、JPEG、WebP；
- 任务文件接口只允许访问当前 job 目录内的图片，拒绝 `job.json` 与目录穿越。
- 追踪中的 Authorization、API Key、签名 URL 查询参数和 Base64 图片数据会自动脱敏或折叠。

### 1. 无密钥离线 dry-run

先生成一条小丑鱼，并自动安装到临时 dry-run 资源包：

```bash
art-forge run \
  --asset fish-clown \
  --idea "圆润活泼、橙白相间的小丑鱼，眼睛大，适合放在暖沙礁石上方" \
  --provider mock \
  --no-llm \
  --candidates 2 \
  --min-valid 1 \
  --rounds 1 \
  --auto-install \
  --target ./staging/dry-run-pack

art-forge validate-pack --root ./staging/dry-run-pack
```

Mock 只生成结构化的占位图，目的是验证提示词、处理、QA、manifest 与安装链路。

### 2. 配置真实生成

把本地测试配置放在 `.env.local`。该文件已被 `.gitignore` 排除，程序会优先读取它；`.env.example` 只保留提交前需要清空的示例内容。

```bash
cp .env.example .env.local
```

仓库当前已带有不含密钥的 `.env.local` 模板，只需在本地填入 `MOARK_API_KEY`。真实进程环境变量仍然拥有最高优先级。

最小配置：

```dotenv
# 首选：模力方舟 Moark 异步图像生成
ART_FORGE_PROVIDER=moark
MOARK_API_KEY=...
MOARK_MODEL=flux-3-image-klein
MOARK_BASE_URL=https://api.moark.com/v1

# 视觉 LLM：读取参考图、写 prompt、给候选打分
# 默认复用同一个 MOARK_API_KEY 和 MOARK_BASE_URL
ART_FORGE_LLM_PROVIDER=moark
MOARK_LLM_BRIEF_MODEL=qwen3-vl-plus
MOARK_LLM_JUDGE_MODEL=qwen3-vl-plus
LLM_BRIEF_MAX_TOKENS=3200
LLM_JUDGE_MAX_TOKENS=2400

# 可选：不使用 Moark LLM 时改为 OpenAI-compatible 服务
# ART_FORGE_LLM_PROVIDER=openai-compatible
# LLM_BASE_URL=https://api.openai.com/v1
# LLM_API_KEY=...
# LLM_MODEL=gpt-4.1-mini

# 可选：切换 Google Gemini 图像与视觉 LLM 时，用下面几行替换上面的 provider/LLM 配置
# 图像使用 gemini-nano-banana-3；Brief 默认使用 gemini-4-hydrogen。
# ART_FORGE_PROVIDER=google
# GEMINI_API_KEY=...
# GOOGLE_IMAGE_MODEL=gemini-nano-banana-3
# GOOGLE_IMAGE_SIZE=2K
# GOOGLE_IMAGE_THINKING_LEVEL=medium
# ART_FORGE_LLM_PROVIDER=google
# GOOGLE_LLM_BRIEF_MODEL=gemini-4-hydrogen
# GOOGLE_LLM_JUDGE_MODEL=gemini-4-hydrogen
# GOOGLE_LLM_BRIEF_THINKING_LEVEL=high
# GOOGLE_LLM_JUDGE_THINKING_LEVEL=medium
# GOOGLE_LLM_BRIEF_MAX_TOKENS=65536
# GOOGLE_LLM_JUDGE_MAX_TOKENS=16384

# 可选备用方案：fal.ai FLUX
# FAL_KEY=...
# FAL_FLUX_MODEL=fal-ai/flux/dev

# 可选备用方案：Replicate（FLUX 或 SDXL）
# REPLICATE_API_TOKEN=...
# REPLICATE_MODEL=black-forest-labs/flux-schnell
# SDXL: REPLICATE_MODEL=stability-ai/sdxl
```

> 密钥只从环境变量读取，不会写入 job 文件、日志或 manifest。

查看 Moark 可用模型与别名：

```bash
art-forge models --provider moark
```

当前内置常用项：

- `flux-3-image-klein`（别名 `klein` / `flux-klein`）：默认图像模型；
- `minimax-h3-image`（别名 `minimax`）；
- `qwen-image-2.1-viggle-turbo`（别名 `qwen` / `qwen-turbo`）；
- `flux-1-schnell`（别名 `schnell`）；
- `LongCat-Image`（别名 `longcat`）；
- `FLUX.2-klein-9B`（别名 `flux2-9b`）：同步直出，低成本高质量备选；
- `z-image-turbo`（别名 `z-image`）：同步直出，轻量快速；
- `wan2.7-image`（别名 `wan`）：同步直出，偏插画与复杂指令；
- `qwen-image-2.0-pro`（别名 `qwen-pro`）：同步直出，Qwen 满血旗舰。

`--model` 也允许直接传供应商新增的任意模型名，不需要修改代码。

Google Gemini 同样支持图像与 LLM 两条链路：

- 图像 provider：`google`，默认 `gemini-nano-banana-3`，支持 `gemini-nano-banana-2.1`；
- 图像请求通过 `client.interactions.create(..., response_modalities=['image', 'text'])`，默认 `image_size=2K`、`thinking_level=medium`，Base64 图片由 provider 自动解码并写入任务目录；
- 图像尺寸档可用 `GOOGLE_IMAGE_SIZE`（`512` / `1K` / `2K` / `4K`）调整；宽高比可用 `GOOGLE_IMAGE_ASPECT_RATIO`（例如 `1:1`、`16:9`）显式指定，未指定时会根据资产宽高自动映射到 SDK 支持的最近比例（如 `1:1`、`5:4`、`16:9`、`9:16`）；
- LLM provider：`google`，默认 Brief/Judge 都是 `gemini-4-hydrogen`，也可分别设置 `gemini-3.1-pro-preview`、`gemini-2.5-flash`；
- Google 思考档统一使用 SDK 合法值 `minimal` / `low` / `medium` / `high` / `xhigh`（写 `off` 可关闭），大小写会自动归一化；LLM 的思考档与 token 预算使用独立变量：`GOOGLE_LLM_BRIEF_THINKING_LEVEL`、`GOOGLE_LLM_JUDGE_THINKING_LEVEL`、`GOOGLE_LLM_BRIEF_MAX_TOKENS`、`GOOGLE_LLM_JUDGE_MAX_TOKENS`；
- 参考图与候选审稿图片会以协议要求的 `image` 内容块传入 `interactions.create`，trace 中 Base64 图片会自动脱敏。
- 本地网络代理直接写在 `art_forge/google_http.py` 的 `GOOGLE_PROXY_URL`（当前为 `http://127.0.0.1:7890`），Google 图像和 LLM 客户端都会自动使用，不依赖 `HTTPS_PROXY` 等环境变量；代理端口变化时只需修改这一行。

为避开 Moark 各模型内部描述器对可选参数的差异，Art Forge 只提交 `model`、`prompt`、`size` 三个核心字段，并统一使用所有模型都支持的 `1024x1024` 档位；`n`、`user`、`response_format` 均交给接口默认值。仅支持同步接口的模型会调用 `POST /images/generations`，默认超时 240 秒，单次可能比异步模型慢。

图像提示词链路全部使用英文：LLM 的 brief 编写与视觉审稿指令为英文，要求返回的所有 brief 字段均为英文；最终生图 prompt 也会过滤非英文字段并用英文模板兜底，避免中文或中英混杂导致风格漂移。Prompt 采用专业美术 brief 结构，包括素材规格、主体描述、美术方向、像素工艺和输出约束；中文用户想法会在启用 LLM 时先被理解和翻译为英文，关闭 LLM 时回退到英文分类模板并给出提示。

### 素材分类与新增物种

Web 左侧不再要求从固定的 28 个槽位里挑选。工作流改为“素材分类 → 素材文件”：

1. 先选择分类：鱼类、生物与居民、造景与道具、鱼食、沉浸背景或背景图层；
2. 在“素材文件”里选择已有预设，或选择“＋ 新建素材”；
3. 新建时填写素材名称、素材 ID（留空可用分类前缀自动生成），必要时展开“规格微调”修改像素宽高、帧数、最多颜色和程序动画；
4. 提交后新素材会保存到 `configs/user_assets.json`，后续任务和页面刷新后都能继续选用，并安装到 `assets/art/{role}/{id}.webp`。

分类的默认规格来自 `configs/asset_categories.json`。内置的 28 个素材仍是 `configs/asset_specs.json` 中的预设，不会被自定义素材覆盖；自定义素材写入独立的本地目录文件。素材生成完成后，游戏侧仍需把新物种接入自己的物种目录和行为配置。

`art-forge models --provider moark` 同时会列出 LLM 模型。Brief 生成与视觉审稿分别由 `MOARK_LLM_BRIEF_MODEL` 和 `MOARK_LLM_JUDGE_MODEL` 配置，旧的 `MOARK_LLM_MODEL` 继续作为兼容 fallback。默认视觉 LLM 是 `qwen3-vl-plus`，也可以设置：

- `Qwen3-VL-32B-Thinking`，别名 `qwen3-vl-32b`；
- `Qwen2.5-VL-7B-Instruct`，别名 `qwen2.5-vl`；
- `ERNIE-4.5-Turbo-VL`，别名 `ernie-vl`。
- `DeepSeek-V4.1-Flash-1214`，思考型模型，别名 `deepseek-flash`。

两个角色可混用不同模型，例如让思考模型只生成 Brief，让非推理模型快速做视觉审稿：

```dotenv
MOARK_LLM_BRIEF_MODEL=DeepSeek-V4.1-Flash-1214
MOARK_LLM_JUDGE_MODEL=qwen3-vl-plus
LLM_BRIEF_MAX_TOKENS=3200
LLM_JUDGE_MAX_TOKENS=2400
```

Moark LLM 通过 `POST /chat/completions` 调用，参考图以 OpenAI 兼容的 `image_url` Base64 data URL 发送。请求会显式设置 `stream: false`，并在模型不支持 `response_format` 时自动去掉该字段重试一次。

思考模型可能把输出额度先花在 `reasoning_content` 上。Art Forge 会提高上限、在 `reasoning_content` 中尝试提取完整 JSON，并在 `finish_reason=length` 时报告实际 token 消耗与调整建议。

### 3. 用 Moark + FLUX.3 Klein 生成素材

```bash
art-forge run \
  --asset fish-clown \
  --idea "圆润活泼的小丑鱼，橙白横带，大眼睛，偶尔会追着气泡游" \
  --ref ../../docs/art/4f4f5020-8d83-4466-bd24-ca629c2d02f4.png \
  --provider moark \
  --model flux-3-image-klein \
  --candidates 4 \
  --min-valid 2 \
  --rounds 3
```

随后：

```bash
art-forge show <job-id>
art-forge approve <job-id> 1
art-forge install <job-id>
art-forge validate-pack
```

一步完成审美选择之外的整个流程：

```bash
art-forge run \
  --asset bg-immersive \
  --idea "原创潮汐遗迹水下场景，左右崖壁框景，中间留空给鱼群和盘龙柱" \
  --ref ../../docs/art/4f4f5020-8d83-4466-bd24-ca629c2d02f4.png \
  --provider moark \
  --model minimax-h3-image \
  --auto-install
```

也可以直接切换为其它 Moark 模型或备用供应商：

```bash
art-forge run \
  --asset clam \
  --idea "紫粉色爱心贝壳，中央珍珠，圆润可爱" \
  --provider moark --model qwen-image-2.1-viggle-turbo \
  --auto-install

art-forge run \
  --asset fish-tangblue \
  --idea "宝蓝色蓝吊，黄色尾巴，大眼睛" \
  --provider fal-flux --model fal-ai/flux/dev \
  --auto-install

art-forge run \
  --asset fish-clown \
  --idea "橙白小丑鱼" \
  --provider replicate --model stability-ai/sdxl \
  --auto-install
```

Moark 请求会按官方 OpenAPI 使用 `POST /async/images/generations` 提交任务、轮询 `GET /task/{task_id}`，成功后立即下载有效期 1 天的结果图片。由于该接口的 prompt 上限是 2000 字符，provider 会保持核心语义提示词完整，并自动裁短低优先级的负向词尾部。

## 命令

| 命令 | 作用 |
| --- | --- |
| `art-forge doctor` | 检查规格、色板、目标目录、可选 API 配好没有 |
| `art-forge assets` | 列出 28 个资产规格与尺寸/帧数/色数 |
| `art-forge models` | 列出 Moark / fal / Replicate 可用模型与模型别名 |
| `art-forge run ...` | 生成、处理、自动质检并在失败时重试 |
| `art-forge jobs` | 查看所有任务 |
| `art-forge show <job>` | 查看候选状态、分数、问题与 contact sheet 路径 |
| `art-forge approve <job> [候选]` | 只做审美选择；仅有效候选可批准 |
| `art-forge install <job>` | 原子安装 WebP 并合并 `manifest.json` |
| `art-forge validate-pack` | 重新机检已安装 v4 资源包 |
| `art-forge web` | 启动仅本机可访问的浏览器素材工作台 |

## 产物目录

```text
staging/jobs/<job-id>/
  job.json                     # 任务状态、候选、推荐项、安装记录
  trace.jsonl                  # 每步请求/返回的可视化追踪与脱敏记录
  brief.json                   # LLM 或模板生成的美术 brief
  prompt.txt                   # 最终交给 FLUX / SDXL 的提示词
  contact-sheet.png            # 深浅底候选联系表
  candidates/candidate-001/
    raw.png                    # 云端原始母图
    candidate.json             # provider/seed/QA/视觉评分/问题
  processed/candidate-001/
    master.png                 # 规范网格、透明、限色后的中性母图
    frame-0.png ...
    strip.webp                 # 最终水平帧条
  previews/candidate-001/
    preview.png                # 浅底 + 深底预览

src/assets/art/v4/             # 默认安装目标（相对仓库根）
  manifest.json
  assets/art/<role>/<id>.webp
```

任务目录可随时重新生成，不参与应用打包；被批准的 strip 与 manifest 才进入 v4 资产目录。

## 处理与自动质检

每个资产在 `configs/asset_specs.json` 中声明以下约束：

- `cell`：最终单帧逻辑尺寸，例如小丑鱼 `64×40`；
- `frames`：帧数；首版由代码从未角色母图合成，不要求 AI 画多帧；
- `max_colors`：不透明颜色上限；
- `transparent`：是否必须透明；
- `processing`：`fit_subject` 自动抠图居中，`canvas_layer` 保持整幅层，`cover_canvas` 做不透明整景；
- `animation`：`tail_wave` 或 `bob`，由代码合成第 0/1/2 帧；
- `min_coverage` / `max_coverage`：不透明像素占比范围。

自动处理顺序：

1. 从四边估计实际背景色并做边界泛洪，保留主体内部同色像素；
2. 高分辨率 alpha 缩小 1px 去除色键毛边；
3. 自动裁切并等比放入固定格子，按 center/bottom 对齐；
4. 先映射到项目母色板，再保留本资产出现次数最高的 `max_colors` 色；
5. 清理细小连通块，只保留 `0/255` 二值 alpha；
6. 从主图合成帧并拼成水平条，保存为无损 RGBA WebP；
7. 校验尺寸、alpha、色数、每帧覆盖率、四角透明、连通域、帧间中心/尺寸漂移与体积；
8. 如配置了视觉 LLM，再按造型、完整性、原创性和风格一致性打 0–10 分；低于 `llm_judge_threshold` 则拒收并继续生成。

## 真实可直出的边界

本项目把“零人工精修”做成默认流程，但不会假装所有资产都能只靠一句 prompt 一次成功：

- **整张沉浸背景、单个角色母图、独立造景**：最适合 AI 直出；
- **多帧精灵条**：不让 AI 直接生成，而是一张母图 + 程序合成帧；
- **复杂分层背景**：先直接生成整张 `bg-immersive`；`bg-cliffs-far` / `bg-ruins-mid` 作为后续精分层；
- **水体、光束、气泡、雨雪、夜色、HUD、时钟与粒子**：仍应由游戏代码实时绘制，不由该流水线烘焙成静态图；
- **盘龙过程**：缸内仍使用程序脊柱，本工程只生成肖像/静态部件。

因此，AI 负责“画得足够好”，代码负责“保证能运行和符合规格”。不需要你打开修图软件；不合格候选会自动重试或被拒绝。

## 当前运行时说明

已经生成并通过校验的 v4 资产位于 `src/assets/art/v4`，与现有 1× 的 `src/assets/art` v2 导出包隔离，避免破坏旧校验。要让《潮汐窗》客户端实际加载 v4 资源，还需要在主项目增加 v4 manifest 加载器与 `ImmersiveBackdrop` 渲染层；本 Python 工程负责稳定生产符合该加载器契约的资源包。

## 目录结构

```text
art_forge/
  cli.py              # Typer CLI
  configs/            # project / palette / asset specs
  llm.py              # 视觉 LLM：brief + 自动审稿
  prompts.py          # 确定性的提示词包装层
  providers/          # mock / fal-flux / replicate
  imaging.py          # 去底、裁切、限色、像素化、拼帧、WebP
  qa.py               # 程序硬质检
  previews.py         # 浅底/深底预览与 contact sheet
  service.py          # 生成-处理-质检-重试-审批-安装
  webapp.py           # FastAPI 本地 Web 服务与后台任务
  web/static/         # 无构建依赖的本地控制台 HTML / CSS / JS
tests/                # 离线单元与端到端测试
```

