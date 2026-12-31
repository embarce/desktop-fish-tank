# 精灵图管线 · 改造计划与设计文档（S0–S4）

日期：2026-12-31。状态：**v1 执行稿（S0 已细化到文件级，S1–S4 为任务框架，开工前需细化当期任务）**。

上游文档：[SPRITE_PIPELINE_EXPLORATION.md](SPRITE_PIPELINE_EXPLORATION.md)（讨论与拍板记录，含 AI 平台调研、路线矩阵、三层部件策略的完整论证）。**本文档不重复论证，只回答"做什么、改哪些文件、接口长什么样、怎么验收"。** 两份文档分工：探索文档 = 为什么；本文档 = 怎么干。

---

## 0. 本文档怎么用（给执行者）

1. **按分期推进，按任务勾销**。§2 是进度台账，每完成一个任务把 `[ ]` 改为 `[x]` 并注明提交哈希。中断后从台账恢复，不重读全文。
2. **每个任务六要素**：目标 / 涉及文件 / 接口契约 / 步骤 / 验收 / 回滚。接口契约为硬约束——实现可以超出，不得偏离签名与语义。
3. **开工某分期前**：先读 §1 全局契约 + 当期任务；若当期任务只有框架（S2–S4），先按同样六要素细化再动手，细化结果写回本文档。
4. **全局契约是红线**：任何任务与 §1 冲突时，停下来更新契约并记录原因，不允许任务私自偏离。
5. **每期收尾**：跑 §8 全局验收清单，全绿才允许进入下一期。

---

## 1. 全局技术契约

### 1.1 目录与命名

```text
src/app/theme/sprite-registry.ts        ← 精灵资源唯一入口（S0 新增）
src/app/render/pixi-tank.ts             ← Pixi 主场景渲染器（S0 新增）
src/app/render/pixi-atmosphere.ts       ← 现状氛围层，S0 并入 pixi-tank 后删除
src/app/theme/art.ts                    ← Canvas 2D 程序化绘制（迁移期保留，退役于 S2）
src/assets/art/sprites/                 ← v5 精灵包根目录（S0 新增）
  {speciesId}.webp                      ← 水平帧条
  {speciesId}.json                      ← Pixi Spritesheet v5 元数据
  {speciesId}@2x.webp                   ← 可选高分屏副本
tools/art-forge/art_forge/postprocess/  ← 视频路线后处理（S1 新增）
tools/art-forge/art_forge/providers/pixellab.py        ← S1 新增
tools/art-forge/art_forge/providers/retro_diffusion.py ← S1 新增
tools/art-forge/art_forge/providers/video2frames.py    ← S1 新增
```

命名约定：

- 物种 id 沿用 `art.ts` 的 `CreatureKind`（`clown`、`turtle-green`、`octo-coral`…），不做第二套 id。
- 动画轨道名 = 状态名（§1.4），叠加轨道加命名空间前缀：`eye`、`fx`（如 `eye.blink`、`fx.glow`）。
- 精灵包版本写在 JSON `meta.version`，语义为素材内容版本（改帧图必须升版本）。

### 1.2 精灵包格式：Pixi Spritesheet v5

**水平条 + JSON 描述**，不引入纹理图集打包器。JSON 示例（`clown.json`）：

```json
{
  "frames": {
    "clown cruise 0": { "frame": { "x": 0, "y": 0, "w": 48, "h": 32 } },
    "clown cruise 1": { "frame": { "x": 48, "y": 0, "w": 48, "h": 32 } },
    "clown cruise 2": { "frame": { "x": 96, "y": 0, "w": 48, "h": 32 } }
  },
  "animations": {
    "cruise": ["clown cruise 0", "clown cruise 1", "clown cruise 2"],
    "eye.blink": ["clown eye.blink 0", "clown eye.blink 1"]
  },
  "meta": {
    "image": "clown.webp",
    "version": "1.0.0",
    "checksum": "sha256:…",
    "size": { "w": 144, "h": 32 },
    "scale": 1,
    "anchor": { "x": 0.5, "y": 0.62 },
    "fps": { "cruise": 8, "idle": 4, "burst": 12 },
    "loop": { "cruise": true, "turn": false },
    "palette": "studio.lanterntide.master-v1"
  }
}
```

硬性规则：

- `frames` 键名格式固定为 `{speciesId} {track} {frameIndex}`，格线按帧宽对齐。
- `meta.anchor` 全帧共享一个锚点（归一化坐标）；叠加轨道（`eye.*`/`fx.*`）各自带锚点，存于各自帧键的附加字段 `anchor`（v5 允许 meta 扩展字段）。
- `meta.checksum` 为帧条文件的 sha256，registry 热替换时校验；校验失败按缺失包处理（降级）。
- 帧条必须过现有工艺：母色板量化、二值 alpha（0/255）、nearest 采样。`scripts/check-art.mjs` 扩展为同时校验 JSON 与 checksum（S0 任务 T0.2）。

### 1.3 运行时接口契约

**sprite-registry**（`src/app/theme/sprite-registry.ts`，S0）：

```ts
import type { CreatureKind } from './art';

export type AnimTrack = 'idle' | 'cruise' | 'burst' | 'turn' | 'feed'
  | 'startle' | 'sleep' | 'evolve' | `eye.${string}` | `fx.${string}`;

export interface SpriteBinding {
  readonly kind: 'animated' | 'fallback';
  /** animated：创建即播该轨道的 AnimatedSprite 工厂；fallback：静帧纹理 */
  readonly fps: number;
  readonly loop: boolean;
}

export interface SpriteRegistry {
  /** 主路径：species × track → 可播绑定；查无时自动落级（cruise → idle → fallback），不抛异常 */
  resolve(kind: CreatureKind, track: AnimTrack): SpriteBinding | null;
  /** 进化/入缸前预载；校验 checksum，失败返回 false 且不缓存 */
  preload(packId: string): Promise<boolean>;
  /** 进化热替换：原子换绑定，失败保留旧绑定 */
  swap(kind: CreatureKind, formPackId: string): Promise<void>;
  destroy(): void;
}

export async function createSpriteRegistry(): Promise<SpriteRegistry>;
```

语义约定：

- registry 内部一次性完成能力检测（WebGL2 + Pixi 初始化）；失败则所有 `resolve` 返回 fallback 绑定，调用方无感知。
- 加载时统一 `texture.source.scaleMode = 'nearest'`。
- 按物种 × 轨道缓存 AnimatedSprite 工厂；同物种多居民共享纹理、各持实例。
- **任何失败不阻塞入缸**：preload 失败 → resolve 落 fallback；这是唯一允许的降级路径。

**pixi-tank**（`src/app/render/pixi-tank.ts`，S0）：

```ts
export interface PixiTank {
  readonly canvas: HTMLCanvasElement;
  /** 每帧：吃 TankFrame 只读视图 + registry，渲染全部层 */
  render(frame: TankFrame, time: number): void;
  destroy(): void;
}

export async function createPixiTank(registry: SpriteRegistry): Promise<PixiTank>;
```

- 实现 [PIXIJS_V8_MIGRATION.md](PIXIJS_V8_MIGRATION.md) §3 的 `TankRenderer` 语义：只吃每帧只读视图，不反向调用领域层。
- 层结构（自下而上）：`background → scenery → creatures → atmosphere/effects`。现 `pixi-atmosphere.ts` 的鱼群/光束/焦散/气泡代码并入第四层后删除独立文件。
- 角色 Container 结构：`Container ← AnimatedSprite(身体帧) + [叠加轨道 sprites] + 程序变换（scale 离散档位、rotation、1–2px 抖动）`。
- 初始化参数沿用 pixi-atmosphere 现状：`antialias: false, backgroundAlpha: 0, preference: 'webgl'`，逻辑尺寸 320×280、resolution 2。

**fallback**（S0，与 registry 同文件内实现）：

```ts
/** 静帧 + sin bob：一张主帧纹理 + 幅度 1–2px 的垂直位移。约几十行。 */
function createFallbackSprite(pix: Pix, time: number): Container;
```

静帧来源：WebGL/Pixi 不可用时直接用现有 `art.ts` 程序化绘制单帧（`creatureDesign(kind)` → 静帧 CanvasTexture），不为兜底维护帧条资产。

### 1.4 状态与帧规格

| 轨道 | 帧数 | 基线 fps | loop | 生产来源（对应探索文档 §4 矩阵） |
| --- | --- | --- | --- | --- |
| idle | 4 | 4 | 是 | 程序派生（1–2px 微动）或 RD 短循环 |
| cruise | 6–8 | 8 | 是 | AI 母循环（视频派生/骨架/RD，按物种分型） |
| burst | 4 | 12 | 否 | AI 或程序派生 |
| turn | 3 | 8 | 否 | AI 或程序派生 |
| feed | 4 | 8 | 否 | AI |
| startle | 2 | 12 | 否 | 程序派生 |
| sleep | 2 | 4 | 是 | 程序派生 |
| evolve | 8–12 | 6 | 否 | AI（S3） |

- 运行时 `animationSpeed = fps(track) × f(intensity)`，浮动 ±30%；减少动态模式 ×0.5 并停变换只留低频循环。
- **迁移期兼容**：现有 3 帧条（帧 0 上/摆、1 下/摆、2 中性）由 AnimatedSprite 直接承接，v5 JSON 只需声明 `cruise` 3 格，语义映射零改动（同 `art.ts` `creatureFrame()` 现行为）。
- 查无轨道的落级顺序：目标轨道 → `cruise` → `idle` → fallback。

### 1.5 工艺红线（每个任务验收前自查）

1. 1× 桌宠模式轮廓不糊：nearest 采样 + 整数倍缩放，任何路径不得引入抗锯齿/平滑。
2. alpha 严格 0/255：LUT、量化、后处理不得产生中间透明度。
3. 帧间漂移 ≤ 1 逻辑像素（锚点配准后）；造景帧包围盒完全不动。
4. 性能：10 居民 × (1 AnimatedSprite + 叠加轨 + 变换) 在 60fps 富余。
5. 外部 AI 平台调用必须"显式勾选 + 二次确认"，密钥不可用自动降级，不允许任何自动外呼。

### 1.6 工具链命令

| 场景 | 命令 |
| --- | --- |
| 前端全量校验 | `npm run check`（tsc + vite build + vitest + rust host tests） |
| 单测 | `npm run test` |
| 浏览器端到端 | `npm run test:browser` |
| 素材机检 | `npm run check:art` |
| 素材打包 | `npm run art:pack` |
| art-forge 测试 | `cd tools/art-forge && ~/miniconda3/envs/desktop-fish-tank/bin/python -m pytest tests -q -p no:cacheprovider --basetemp=.pytest-tmp`（沙箱下必须指定 basetemp） |
| art-forge 本地起服 | `~/miniconda3/envs/desktop-fish-tank/bin/python -m art_forge web --no-open` |
| 提交纪律 | 每任务一提交；工作区有用户在途改动时只 `git add` 本任务文件 |

---

## 2. 进度台账

> 执行者在此记账：完成一项改 `[x]`，追加 `(提交哈希)`。

**S0 引擎接管**

- [ ] T0.1 v5 精灵包格式落地：JSON schema 校验脚本 + 现有 WebP 帧条生成 v5 JSON
- [ ] T0.2 `check:art` 扩展：校验 v5 JSON 结构、checksum、锚点与 alpha 二值性
- [ ] T0.3 `sprite-registry.ts`：加载、缓存、resolve 三级落级、fallback、checksum
- [ ] T0.4 `pixi-tank.ts`：四层主场景 + 角色 AnimatedSprite 承接 3 帧条 + 造景静态层
- [ ] T0.5 氛围层并入 pixi-tank 特效层，删除 pixi-atmosphere.ts
- [ ] T0.6 tank.ts 切换渲染入口 + 三档模式（桌宠/标准/减少动态）回归
- [ ] T0.7 S0 收尾：全局验收清单（§8）全绿

**S1 试点双路线**

- [ ] T1.1 art-forge `AnimationProvider` 能力协议 + `pixellab` provider
- [ ] T1.2 `retro_diffusion` provider
- [ ] T1.3 `postprocess/` 模块：色键、循环检测、像素化、锚点配准（+ `video2frames` provider）
- [ ] T1.4 QA 帧间机检扩展 + `make_spritesheet_meta()` v5 导出
- [ ] T1.5 Web UI：路线选择、循环预览（Pixi 播放）、成本预估
- [ ] T1.6 试点生产：龟（A 骨架）+ 水母（B 视频）+ 海草（B 静物摇摆）母循环，过 QA 入缸
- [ ] T1.7 S1 收尾验收

**S2 程序变体层**

- [ ] T2.1 变换层：挤压/转向/重定时/抖动（pixi-tank 内）
- [ ] T2.2 色板 LUT 换色 + 性格相位
- [ ] T2.3 叠加部件轨道（eye/fx）加载与挂载
- [ ] T2.4 Canvas 2D 精灵路径退役（art.ts 仅留兜底静帧）
- [ ] T2.5 S2 收尾验收

**S3 进化接入**

- [ ] T3.1 物种定义 `assets` 段（form → 精灵包映射）
- [ ] T3.2 evolve 轨道 + onFrameChange 定格事件
- [ ] T3.3 预载 + 热替换 + 预载失败取消演出（零半进化）
- [ ] T3.4 物种志活体预览（registry 播放）
- [ ] T3.5 S3 收尾验收（锦鲤线 + 鲨鱼线全阶段）

**S4 放量**

- [ ] T4.1 按 §4 矩阵批量产母循环（分批计划开工前细化）
- [ ] T4.2 全库居民帧动画化 + 三档模式终验

---

## 3. S0 引擎接管（详细任务分解）

> S0 目标（探索文档 §8 原文）：现有 WebP 包真实入缸并按 state 播放；1× 不糊边；兜底可强制触发演示。**S0 全部使用现有 3 帧条与现有 WebP 素材，不引入任何 AI 生成。**

### T0.1 v5 精灵包格式落地

- **目标**：`src/assets/art/` 现有帧条（含 `shark-pack/`）全部具备 v5 JSON；新包放入 `src/assets/art/sprites/`。
- **涉及文件**：`scripts/gen-pixel-pack.mjs`（扩展）、`src/assets/art/sprites/*`（新增）、`src/assets/art/manifest.json`（兼容不动）。
- **接口契约**：JSON 结构 = §1.2；帧条文件名 = `{speciesId}.webp`；`meta.fps/loop` 按 §1.4 基线。
- **步骤**：
  1. 在 `gen-pixel-pack.mjs` 增加 `emitSpritesheetJson(pack)`：按 manifest 条目的 `frames` 数量切格，输出 frames/animations/meta（checksum 用 node `crypto`）。
  2. 3 帧条映射为 `cruise` 轨道；2 帧条（clam、seahorse 等）映射为 `idle`；1 帧条映射为 `fallback`（无 animations，仅单帧 frames）。
  3. 跑 `npm run art:pack` 重新生成，产出物含 JSON。
- **验收**：`npm run art:pack` 无错；抽 3 个 JSON 人检帧矩形与锚点；JSON 帧宽之和 = 帧条宽。
- **回滚**：脚本扩展独立提交，删除 JSON 目录即回退。

### T0.2 check-art 扩展

- **目标**：机检守住 §1.2/§1.5 硬性规则。
- **涉及文件**：`scripts/check-art.mjs`。
- **契约**：新增检查项——JSON 可解析且含必需 meta 字段；checksum 匹配；animations 引用的帧键全部存在；alpha 通道仅 0/255（抽帧校验）；单帧锚点一致性（声明值存在即可，内容配准属 S1 QA）。
- **验收**：故意构造一个坏 JSON（改 checksum），`npm run check:art` 必须报错退出；还原后通过。
- **回滚**：独立提交。

### T0.3 sprite-registry

- **目标**：§1.3 契约的完整实现。
- **涉及文件**：`src/app/theme/sprite-registry.ts`（新增）、`tests/sprite-registry.test.ts`（新增）。
- **步骤**：
  1. 能力检测模块：`WebGL2` 上下文探测 + Pixi `Application.init` 试初始化（失败缓存结果，进程内不重试）。
  2. 加载路径：`Assets.load(`src/assets/art/sprites/${packId}.json`)` → 遍历纹理设 `scaleMode='nearest'` → 校验 `meta.checksum`（从 JSON fetch 帧条 ArrayBuffer 做 sha256，与 `meta.checksum` 比对；失败即降级）。
  3. 工厂缓存：`Map<packId, Map<track, () => AnimatedSprite>>`；fallback 绑定单独缓存。
  4. resolve 落级：目标轨道 → cruise → idle → fallback；全部 miss 返回 fallback 绑定（用 `art.ts` 静帧）。
  5. 单测（vitest，jsdom）：mock Assets，覆盖 命中/落级/checksum 失败降级/能力检测失败全 fallback 四条路径。
- **验收**：`npm run test -- sprite-registry` 全绿；tsc 无错。
- **回滚**：文件独立，不接入主流程即可回退。

### T0.4 pixi-tank

- **目标**：Pixi 主场景四层渲染器，角色层用 AnimatedSprite 播 v5 包。
- **涉及文件**：`src/app/render/pixi-tank.ts`（新增）、`tests/`（渲染快照或冒烟用例视现有测试基建而定）。
- **契约**：§1.3 `PixiTank`；实现 `TankFrame` 只读视图消费语义（对照 [PIXIJS_V8_MIGRATION.md](PIXIJS_V8_MIGRATION.md) §3，实现前先读该节）。
- **步骤**：
  1. `Application.init` 参数照抄 pixi-atmosphere（`antialias:false, backgroundAlpha:0, preference:'webgl', autoStart:false, sharedTicker:false`），逻辑 320×280 / resolution 2。
  2. 四层 Container；background 层暂用纯色/现有背景绘制，scenery 层按 manifest `role: scenery` 挂静态 Texture（1 帧包直接 Texture，2 帧包如 clam 挂 idle AnimatedSprite）。
  3. creatures 层：遍历 `frame.creatures`，每居民一个 Container；`registry.resolve(kind, 'cruise')` → AnimatedSprite；朝向用 `scale.x = ±1`；帧语义沿用 0上/1下/2中性。
  4. 每帧同步位置/状态：从 TankFrame 读坐标与 state，切轨道（切轨时保持当前帧相位可选，S0 允许重置）。
  5. fallback 渲染分支：resolve 返回 fallback 时，画 `art.ts` 静帧 + sin bob。
- **验收**：`npm run build` 通过；dev 模式（`npm run dev`）目检鱼按 state 播放、桌宠 1× 不糊边。
- **回滚**：未接入 tank.ts 前均为纯增量。

### T0.5 氛围层并入

- **目标**：pixi-atmosphere 的鱼群/光束/焦散/气泡成为 pixi-tank 第四层；删除独立文件与独立 canvas。
- **涉及文件**：`src/app/render/pixi-atmosphere.ts`（读→迁→删）、`src/app/render/pixi-tank.ts`、`src/components/tank.ts`。
- **步骤**：把 `makeSchool`/`fishShape` 与 rays/current/caustics/bubbles 的 Graphics 代码平移为 pixi-tank 的 effects 层模块函数（保持函数式、无状态泄漏）；`render()` 签名并入主 render；tank.ts 移除 atmosphere 动态导入。
- **验收**：全仓 `grep -r "pixi-atmosphere"` 仅剩本文档引用；目检氛围效果与迁移前一致。
- **回滚**：整体还原 tank.ts 接线提交。

### T0.6 渲染入口切换与回归

- **目标**：`src/components/tank.ts` 主画布路径切到 pixi-tank；Canvas 2D 路径保留为灰度开关（设置项或 env flag），默认 Pixi。
- **涉及文件**：`src/components/tank.ts`、设置存储相关 bridge。
- **步骤**：
  1. 初始化序：能力检测 → registry → pixi-tank；任一失败 → 走旧 Canvas 2D 路径并标记降级（console.warn 一次）。
  2. 三档模式核查：桌宠（1× 整数缩放）、标准、减少动态（停变换、fps×0.5）。
  3. 点击命中/交互事件坐标换算确认（Pixi canvas 与 DOM 坐标系对齐）。
- **验收**：`npm run check` 全绿；`npm run test:browser` 全绿；强制降级开关打开后目检静帧+bob 可用。
- **回滚**：开关切回 Canvas 2D 即恢复旧行为（迁移期内旧路径始终可用）。

### T0.7 S0 收尾

跑 §8 清单；台账勾销；写提交与遗留问题。

---

## 4. S1 试点双路线（任务框架）

> 目标：两套母循环 + 海草摆动通过 QA 入缸。开工前把以下任务按六要素细化。

### T1.1 动画能力协议 + pixellab provider

- 契约方向：`providers/base.py` 的 `ImageProvider` 增加可选能力方法：

```python
class ImageProvider(ABC):
    # 现有 generate(...) 不变
    def animate(self, *, master_path: Path, brief: AnimationBrief,
                frames: int, output_dir: Path,
                tracer: JobTracer | None = None) -> AnimationResult:
        raise ProviderError(f"{self.name} does not support animation")

@dataclass
class AnimationBrief:
    species_id: str
    track: str            # cruise/idle/...
    palette: np.ndarray   # 母色板
    anchor: tuple[float, float]
    frame_size: tuple[int, int]
    animation_text: str | None = None   # PixelLab 文本动画
    skeleton: str | None = None         # PixelLab 骨架动作
```

- 产出必须过本地归一化（尺寸/锚点对齐 → 母色板重量化 → 二值 alpha），**不信任平台限色**（探索文档 §6.1 防御性原则）。
- 隐私：外部调用保持显式勾选 + 二次确认（§1.5 #5）。

### T1.2 retro_diffusion provider

- 同协议；重点是色板锁定入参 + 4–16 帧循环。

### T1.3 postprocess 模块 + video2frames provider

- 模块函数（一次一职责，均可单测）：

```python
def color_key(image, key_hex, tolerance) -> Image          # 复用 remove_background 思路
def find_loop(frames: list[Image]) -> tuple[int, int]      # 帧差曲线找周期（最简版，探索文档待拍板 #2 的推荐）
def pixelate(image, logical_size, palette) -> Image        # 最近邻降采样 + quantize_rgba
def align_frames(frames, anchor) -> tuple[list[Image], dict]  # 帧间包围盒中心配准，漂移>1px 平移并记 trace
```

- `video2frames` provider：母图两姿态 → I2V（Kling 类）→ 抽帧 → 上述后处理 → 帧条。treadmill 提示词模板入库（`docs/art/` 提示词库新增"固定机位拍静物/原地游动"两类）。

### T1.4 QA + v5 导出

- `qa.py` 增帧间机检：色板越界、锚点漂移、循环首尾差、二值 alpha 抽样。
- `make_spritesheet_meta()`（imaging.py 旁新增）：帧条 + 轨道参数 → §1.2 JSON。

### T1.5 Web UI 改造

- 探索文档 §6.3 全表：路线选择、候选循环预览（页面内直接用 Pixi AnimatedSprite 播候选帧条）、帧间差异迷你图、成本预估与视频路线二次确认。

### T1.6 试点生产

- 龟 = A（PixelLab 骨架）、水母 = B（视频）、海草 = B 静物摇摆；产出过 QA + contact sheet，走 T0 已就位的 registry 入缸试游。

---

## 5. S2 程序变体层（任务框架）

| 任务 | 内容 | 关键约束 |
| --- | --- | --- |
| T2.1 变换层 | 挤压拉伸（scale 96/100/104% 离散档）、turn 帧 + rotation 弧线转向、受击 1–2px 抖动、animationSpeed 重定时 | 变换值必须离散取整，红线 #1 |
| T2.2 LUT + 相位 | 昼夜/主题/性格换色走母色板 LUT 重映射；个体相位浮动 | 不改帧图，不改 alpha |
| T2.3 叠加轨道 | eye/fx 轨道加载、独立锚点挂载到角色 Container 上层、性格参数（瞳孔朝向/眨眼频率）运行时化 | ② 层格式见探索文档 §5.6 |
| T2.4 Canvas 退役 | 删除 Canvas 2D 精灵绘制路径，`art.ts` 仅留 fallback 静帧绘制；灰度开关移除 | 全量回归 + `test:browser` 全绿后才允许执行 |

---

## 6. S3 进化接入（任务框架）

| 任务 | 内容 | 关键约束 |
| --- | --- | --- |
| T3.1 assets 段 | 物种定义加 `form → sprite pack id` 映射；形态共享锚点规范 | 数据驱动，对齐 SPECIES_EVOLUTION.md |
| T3.2 evolve 轨道 | 8–12 帧演出；`onFrameChange` 定格帧触发烟花/横幅（复用现有跃门演出） | 先演出后提交；减少动态跳光效帧 |
| T3.3 预载热替换 | 确认提交 → `preload(targetForm)` 校验 checksum → 演出 → 定格帧 `swap()` → 写存档事务 | 预载失败取消演出，零半进化 |
| T3.4 活体图鉴 | 物种志用 registry 预览轨道播放 | 与缸内同一渲染路径，无特例 |

---

## 7. S4 放量（开工前细化）

按探索文档 §4 矩阵与 §7.4 产能策略分批：种子形态 AI 产 → 中间形态程序派生 → 分支 LUT。批次计划、预算复核（外部价格以开工日牌价为准）与 QA 抽检比例在开工前写进本节。

---

## 8. 全局验收清单（每期收尾跑一遍）

```bash
npm run check          # tsc + build + vitest + rust tests
npm run test:browser   # playwright
npm run check:art      # 素材机检（含 v5 JSON，T0.2 后生效）
npm run check:logo     # 不回归
```

人工目检项：

- [ ] 缸内所有居民按 state 播放对应轨道，无静帧卡死（除强制降级演示）
- [ ] 桌宠 1× 轮廓锐利，无抗锯齿糊边
- [ ] 减少动态模式：停变换、fps 减半、可读性不降
- [ ] 强制触发三类降级（WebGL 失败 / Pixi 异常 / 包缺失）：均落静帧+bob，缸不空
- [ ] 性能：10 居民 60fps（开发者工具帧率计）
- [ ] art-forge 工作台配色与客户端一致（本轮已完成，防回归）

发版前置（仅 Windows）：真机验证 WebView2 透明窗口 × WebGL canvas alpha 组合。

---

## 9. 风险与回滚

| 风险 | 触发信号 | 对策 |
| --- | --- | --- |
| v5 JSON 与 Pixi 版本兼容 | `Assets.load` 解析失败 | 格式即 Pixi 原生 Spritesheet，理论上零转换；失败时检查 `meta` 扩展字段（fps/loop/checksum）是否污染标准解析，必要时移入 `meta.data` 子对象 |
| 灰度期双路径行为漂移 | 切开关后视觉差异 | 迁移期保留旧路径 + `test:browser` 双跑；S2 退役前每周对拍截图 |
| 外部平台风格不符 | 候选 QA 分低 | 提示词库按 species-state 沉淀；连续低分回退该物种走另一路线（矩阵允许换路） |
| 视频路线成本失控 | 单物种 > 预算 2× | 只产母循环不产变体（§1.4）；预算预估常显 + 视频路线二次确认 |
| checksum 机制误伤 | 正常包被拒载 | 生成端与校验端同一 hash 实现；`check:art` 与 registry 校验共享用例 |
| 沙箱/CI pytest 临时目录 | FileExistsError | `--basetemp` 指向工作区内（§1.6 已固化） |

---

## 10. 决策记录

所有"为什么这么定"见 [SPRITE_PIPELINE_EXPLORATION.md](SPRITE_PIPELINE_EXPLORATION.md)：

- §0 六条拍板（全切 Pixi / 帧管姿态变换管物理 / WebGL2 硬基线 / 静帧兜底 / AI 三路线 / 三层部件策略）
- §3 平台调研与价格（2026-12-31 查证）
- §4 动物分型路线矩阵（含造景两行）
- §5.6 部件拆分三层策略与判断标准
- §9 剩余待拍板 #1–#6 的推荐方案（本文档已按推荐方案执行：meta.fps、最简循环检测、用户物种不默认 AI、帧率基线表、试点物种龟+水母、不引入骨骼运行时）
