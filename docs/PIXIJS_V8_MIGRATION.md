# PixiJS v8 鱼缸渲染层改造方案

日期：2026-12-28  
状态：实施方案（视觉方向已确认）  
范围：鱼缸窗口（`float`）与独立鱼缸窗口（`client`）的场景渲染与素材升级；设置页、物种志、海螺窗和现有 DOM HUD 暂不迁入渲染器。

## 1. 结论与边界

按参考图确立的方向，采用 **PixiJS v8 作为鱼缸主场景渲染器**，WebGL2 为稳定基线，WebGPU 不作为首期依赖。参考图属于高密度 2D 像素场景：透视和体积主要由分层背景、精细素材、阶梯光影与水体效果构成，不需要为了“立体感”引入完整 3D 引擎。PixiJS 足以支持这条路线，也能复用现有 Tauri 窗口和 DOM HUD。

1. **先迁渲染基础与主场景**：保留 `320×280` 领域坐标，提升美术母版密度，建立分层场景和可替换素材管线。
2. **按场景层推进**：背景/礁石、水体、造景、角色、环境光依次替换；每层与现有逻辑对接并做视觉验收。
3. **按平台验收后切默认**：Canvas 2D 在迁移期保留作回退，Pixi 完成透明窗口和性能回归后成为默认渲染器。

本次不替换的东西：

- `Pond`、物种、造景、硬件映射、日常与陪伴等业务状态仍留在领域层；
- HUD、按钮、提示、潮汐匣、设置、物种志继续使用 DOM，保留可访问性与现有测试；
- Tauri 窗口、IPC、SQLite、透明置顶窗口和整数倍缩放规则不变；
- 透明桌宠继续保留 Canvas 2D 运行时降级，不把 WebGL 是否可用变成产品启动前提；
- 暂不引入 Three.js、Phaser、Spine、Rive 或 WebGPU-only 实现。

参考图的视觉语言定为：高密度但仍清晰成簇的像素绘制、冷蓝水体与暖色沙地/角色对比、明显的前中远景、上方水面光束、局部焦散和柔和体积感，以及深海军蓝 HUD 面板。素材边缘保持像素工艺，氛围光只放在独立背景/特效层，不把整幅画面糊化。参考图里的按钮和 HUD 只作为风格线索，现有 DOM 组件继续承担真实交互。

PixiJS 只是实现手段，不能替代素材与动画升级。首轮不引入 Spine/Rive；动画时间轴和资产方向继续参考 [ANIMATION_UPGRADE_DESIGN.md](ANIMATION_UPGRADE_DESIGN.md) 与 [画风改造与AI美术生产总方案.md](art/画风改造与AI美术生产总方案.md)。

## 2. 现状与改造动因

当前鱼缸的单一绘制入口在 [tank.ts](../src/components/tank.ts) 的 `draw()`：每帧取得 Canvas 2D 上下文，按固定顺序调用 `art.ts`、`scenery-design-art.ts` 和 `Pond` 的绘制方法。领域对象直接接收 `CanvasRenderingContext2D`，例如 `Pond.paint()`、`paintTucked()`、`paintDragonBack()`。

这带来三个限制：

| 限制 | 当前表现 | PixiJS 改造后的能力 |
| --- | --- | --- |
| 所有内容压进一个 2D 上下文 | 难以单独缓存、复用或对某一层施加 GPU 效果 | 场景树分层，静态层、角色、粒子、水体可独立更新 |
| 绘制能力受 Canvas 2D 限制 | 水色、夜色、光束主要是矩形和 `source-atop` 蒙版 | RenderTexture、遮罩、混合模式、自定义 GLSL/WGSL Shader |
| 领域层和绘制实现耦合 | `Pond` 直接调用 `ctx.fillRect`/`drawImage` | 若验证后迁移，抽出渲染模型供 Canvas 与 Pixi 消费；垂直切片不先做全量解耦 |

不能只把 `CanvasRenderingContext2D` 换成 Pixi `Application` 后逐函数翻译。那样既得不到分层收益，也会把领域层绑定到新渲染器。但也不应在验证前就为完整双渲染器体系做大规模重构。垂直切片可以先从 `tank.ts` 旁路读取最少的场景状态；只有验证通过、准备扩大迁移时，才建立完整的 `SceneModel` 和 `TankRenderer` 接口。

## 3. 目标架构

```text
系统采样 / 设置 / 时钟 / 天气
                │
                ▼
       Pond + Habitat + Scenery
                │  buildSceneModel()
                ▼
          SceneModel（每帧只读视图）
                │
       ┌────────┴─────────┐
       ▼                  ▼
 Canvas2DRenderer     PixiSlice
 当前正式实现          实验性垂直切片
       │                  │
       └────────┬─────────┘
                ▼
       透明 Canvas（640×560；两种实现可单独比较）
                │
       DOM HUD / 点击命中 / Tauri 窗口
```

### 3.1 渲染器接口

新增 `src/app/render/types.ts`，由鱼缸组件持有渲染器，而不是由领域层持有：

```ts
export type RendererKind = 'pixi' | 'canvas2d';

export interface TankRenderer {
  readonly kind: RendererKind;
  readonly canvas: HTMLCanvasElement;
  resize(size: TankRenderSize): void;
  render(frame: TankFrame): void;
  setQuality(quality: RenderQuality): void;
  destroy(): void;
}

export interface TankRendererFactory {
  create(options: TankRendererOptions): Promise<TankRenderer>;
}
```

约束：

- `TankRenderer.render()` 只消费 `TankFrame`，不调用 `pond.step()`；
- 动画循环仍由 `tank.ts` 现有的 `requestAnimationFrame` 驱动，**不启用 Pixi 自己的 Ticker**，避免双时钟、双步进和隐藏窗口继续耗电；
- `TankRenderer` 不处理 DOM、IPC、音频和业务事件；
- 点击坐标继续按 320×280 逻辑坐标计算，不改成 Pixi 命中测试；
- `tank.ts` 的 `shell.dataset.renderer = 'pixi' | 'canvas2d'` 用于测试和诊断。

### 3.2 SceneModel

把“画什么”和“怎么画”分开。`Pond` 不再导入任何 Pixi 类型，也不再接收 `CanvasRenderingContext2D`。它向渲染适配层提供稳定的渲染描述：

```ts
export interface TankFrame {
  time: number;
  reducedMotion: boolean;
  nightMix: number;
  habitat: HabitatState;
  scenery: SceneryDesign | null;
  clock: ClockView;
  weather: string;
  actors: readonly ActorView[];
  tucked: readonly TuckedActorView[];
  dragonBack: DragonView | null;
  dragonFront: DragonView | null;
  pellets: readonly PelletView[];
  ripples: readonly RippleView[];
  bubbles: readonly BubbleView[];
  sparks: readonly SparkView[];
  fireworks: readonly FireworkView[];
}
```

全量迁移时，`ActorView` 只包含 `id`、物种、变体、位置、朝向、帧号、缩放、所在层和自定义纹理键。`Pond` 继续负责路径、避让、栖位、惊散、喂食和龙绕柱，但不再知道精灵如何上传 GPU 或如何应用 Shader。该改造不属于 P0/P1 垂直切片。

性能上不要每帧重新创建完整对象树：`buildSceneModel()` 写入复用的帧缓冲区，Pixi 层按 `actor.id` 复用 `Sprite`，仅在居民切换、物种形态变化或造景更换时增删节点。

### 3.3 场景分层

Pixi 舞台只建立一个 `world` 根容器，内部按现有绘制顺序固定分层。层名和顺序如下：

```text
world
├─ L0 backdrop            沉浸模式远景、水体底色（透明桌宠可关闭）
├─ L1 waterBack          后层水纹、深度雾、远景光束
├─ L2 reefStatic         礁石、沙地、接触阴影（可静态缓存）
├─ L3 sceneryBack        造景后层与主题底物
├─ L4 dragonBack         龙绕柱的远侧身体
├─ L5 pillars            盘龙柱、龙门
├─ L6 tuckedActors       石洞/海草中的居民（带遮罩或透明度）
├─ L7 reefMotion         海草、贝壳、珊瑚等环境运动
├─ L8 conch              海螺与高光
├─ L9 actors             按 y 排序的居民、鱼食、气泡、涟漪、粒子
├─ L10 sceneryFront      造景前层
├─ L11 waterFront        水体前层、温度/压力反馈
├─ L12 atmosphere        天气、夜色 LUT、夜间微光
└─ L13 pixelOverlay      像素时钟与必须在画布内的状态装饰
```

DOM HUD 永远位于 Canvas 之上，不迁进 Pixi。这样中文排版、焦点、屏幕阅读器、提示条和窗口拖动区域不受渲染引擎影响。

## 4. PixiJS 初始化与兼容策略

### 4.1 动态加载与降级

`pixi.js` 只在鱼缸和独立鱼缸视图中动态 `import()`，设置页、物种志和海螺窗不下载渲染引擎代码。启动流程：

1. 先创建与当前一致的 `<canvas>` 容器并尝试 `createPixiRenderer()`；
2. 初始化参数固定为 `preference: 'webgl'`、`antialias: false`、`backgroundAlpha: 0`、`roundPixels: true`；
3. WebGL2 不可用、Pixi 初始化失败或上下文创建失败时，立即回退 `Canvas2DRenderer`；
4. 监听 `webglcontextlost`：阻止默认恢复流程并切回 Canvas 2D，避免窗口空白；
5. `webglcontextrestored` 后可以重建 Pixi 层，但必须从当前 `Pond` 状态重新生成场景，不能恢复旧帧快照。

迁移期通过 `?renderer=pixi|canvas2d` 强制切换，不写入偏好存储。生产默认在 P3 跨平台验收完成后切到 Pixi。

### 4.2 像素清晰度与坐标

第一阶段保持现有像素规格不变：

- 逻辑画布 `320×280`，Pixi `Application` 使用逻辑尺寸 320×280、`resolution: 2`，最终 backing store 仍为 640×560；
- 所有纹理 `scaleMode = 'nearest'`，所有角色坐标在写入 Pixi 前 `Math.round()`；
- 不旋转像素精灵，翻转使用整数镜像，禁止任意角度旋转和非整数缩放；
- 发光、折射、焦散等 Shader 在低分辨率层完成，再与像素层合成，避免滤镜把 1px 轮廓软化；
- 透明桌宠的 0.5× 仍由现有 CSS 整数缩放和 `image-rendering: pixelated` 控制，不让 Pixi 自行按设备像素比改变逻辑尺寸。

第二阶段若按 v4 美术规范启用 `640×560` 母版网格，则保持 SceneUnit 仍为 `320×280`：领域坐标乘 2 映射到美术网格，透明桌宠使用清单中的 `compact` LOD 或 320×280 版本，不把 640×560 母版直接非整数缩小。

### 4.3 透明窗口约束

Tauri 透明置顶窗口是硬约束，Pixi 渲染不能污染透明区域：

- 清屏必须使用透明背景，禁止任何全屏不透明后处理；
- 夜色、温度、压力等整景效果只能修改已有不透明像素；过渡期用检查 `alpha > 0` 的 Shader 还原 `source-atop` 语义，正式方案改为色板 LUT；
- 屏幕空间辉光只能作用于独立 `fx` RenderTexture，再按 alpha 合成回 `world`，不能产生包围整幅画布的暗边或半透明矩形；
- 透明桌宠不初始化沉浸模式的大面积背景纹理和无用滤镜；
- Playwright 继续检查画布四角和空白区域 alpha 为 0，并在 macOS、Windows 的真实 Tauri 窗口各做一次壁纸叠放检查。

## 5. 资产与纹理管线

新增 `TextureRegistry`，统一管理程序化像素、WebP 图集和用户自定义物种纹理：

```ts
export interface TextureRegistry {
  get(id: string, frame: number, lod: 'compact' | 'master'): Texture | null;
  registerRuntime(key: string, frames: HTMLCanvasElement[]): void;
  invalidate(prefix?: string): void;
  dispose(): void;
}
```

改造规则：

1. `art.ts` 继续保留程序化像素生成和 Canvas 2D 兜底，但不再成为唯一运行时真源；
2. `Pix` 缓冲通过一张小离屏 Canvas 转成 `Texture`，同一 key 只上传一次；
3. `registerRuntimeSprite()`、`clearRuntimeSprites()` 对应同步到 `TextureRegistry`，自定义物种换图后销毁旧 GPU 纹理；
4. 现有 [manifest.json](../src/assets/art/manifest.json) 的 25 槽水平帧条可先直接接入，不等待 v4 部件动画包全部完成；
5. 新清单字段优先按 `cell`、`frames`、`anchor`、`layer`、`lod`、`atlas` 补齐；缺少字段时继续按旧规则从图片尺寸推导；
6. 纹理加载失败时回退程序化 `Pix`，不能白屏；清单和素材校验继续由 `check:art` 扩展负责。

需要注意三个特殊资产：

- **守护龙**：当前由 CPU 光栅化为 320×280 图层。迁移初期继续光栅化，只把裁剪后的结果作为动态纹理上传；后续再把龙节、鬃毛和头部拆成独立 Sprite/网格，避免一次改造同时重写龙的运动学。
- **石洞/海草遮挡**：石洞用 Pixi 椭圆遮罩或等效 Shader，海草遮挡先使用群组透明度；不要把居民整张烘进背景。
- **像素时钟**：先保留离屏像素位图转纹理，确保字形和像素对齐完全一致；不要直接换成 Pixi `Text`，直到有经过校验的像素中文字体图集。

## 6. 视觉升级路线

视觉改造必须在等价迁移通过验收后逐项开启，每项都带独立的 `quality` 开关，便于对比和回退。

### 6.1 水体与空间

1. 将静态远景、中景、前景分别预合成到 `RenderTexture`，只有主题、昼夜、造景或尺寸变化时重绘；
2. 前景水体使用自定义 Shader，对背景层做低分辨率 UV 位移，形成局部折射，不模糊角色轮廓；
3. 焦散使用 4–8 帧程序化纹理或低分辨率 Shader 投在礁石顶面和角色背部，透明桌宠可关闭；
4. 光束使用 2–3 个分层透明带或 Shader 层，角度缓慢变化，减少动态模式退化为静态硬边光带；
5. 远景、中景、角色之间加入 1–2 逻辑像素视差或明暗对比差，不使用景深模糊。

### 6.2 角色与演出

1. 角色按速度、状态和体型采样帧相位，整帧切换逐步过渡到 [ANIMATION_UPGRADE_DESIGN.md](ANIMATION_UPGRADE_DESIGN.md) 的部件错相时间轴；
2. 对受惊、抢食、进化和跃门等短事件增加局部轮廓光、速度残影和粒子，不给所有角色常驻泛光；
3. 龙和大型角色的前层、后层继续分别渲染，保证盘柱遮挡自然；
4. 夜景和主题切换最终使用色板 LUT Shader，保持二值 alpha 和原有色阶对比，不叠加整屏灰蓝蒙版。

### 6.3 质量档位

| 档位 | 行为 |
| --- | --- |
| `high` | 水体折射、动态焦散、光束、局部辉光、全部粒子 |
| `balanced` | 保留水体折射与明暗 LUT，焦散使用预烘焙帧，关闭屏幕空间辉光 |
| `performance` | 静态背景纹理、低频更新焦散、少量粒子，不运行全屏 Shader |

`reducedMotion` 是独立于性能档位的无障碍偏好：关闭视差、动态光束、焦散动画、震屏和事件残影，只保留低帧率状态变化。

## 7. 代码改造清单

新增目录建议：

```text
src/app/render/
├─ types.ts                    TankRenderer、TankFrame、质量档位
├─ scene-model.ts              Pond/环境 → 只读渲染模型
├─ create-renderer.ts          动态加载、能力检测、降级
├─ assets/
│  ├─ texture-registry.ts      纹理、运行时 Sprite、销毁
│  └─ manifest-loader.ts       旧清单与 v4 清单兼容
├─ canvas2d/
│  └─ canvas-renderer.ts       现有绘制迁移为兼容实现
└─ pixi/
   ├─ pixi-renderer.ts         初始化、RenderTexture、渲染入口
   ├─ layers.ts                固定场景层与节点复用
   ├─ actors.ts                Sprite 池与排序
   └─ filters/
      ├─ alpha-tint.ts         过渡期 alpha-aware 夜色
      ├─ palette-lut.ts        主题与昼夜色板
      └─ water.ts              折射、焦散与光束
```

既有文件调整：

| 文件 | 调整 |
| --- | --- |
| [tank.ts](../src/components/tank.ts) | 验证阶段保留 DOM、输入、业务协调和 RAF；通过实验入口绘制切片。全量迁移时再接入 `TankRenderer` |
| [pond.ts](../src/app/domain/pond.ts) | 验证阶段只提供切片所需状态；全量迁移获批后再移除 `paint*` 对 Canvas 上下文的依赖并输出渲染数据 |
| [art.ts](../src/app/theme/art.ts) | 保留程序化像素源和 Canvas 2D 兜底；新增面向 Pixi 的纹理获取接口，逐步拆出静态层与动态层 |
| [scenery-design-art.ts](../src/app/theme/scenery-design-art.ts) | 保留 Canvas 兜底，增加按后层/前层生成纹理或显示对象的适配 |
| [species-art.ts](../src/app/theme/species-art.ts) | 自定义形态输出到 `TextureRegistry`，不再只注册 `HTMLCanvasElement` |
| [package.json](../package.json) | 垂直切片确认依赖可行后再新增 `pixi.js`；不引入额外滤镜包，先实现本项目需要的少量 Shader |

`art.ts` 不需要在第一步被拆空。正确的收敛顺序是：先让 Canvas 2D 和新 Pixi 都消费 `SceneModel`，再逐个把 `art.ts` 的函数从“直接画 ctx”改成“生成 Pix 或静态纹理”，最终只保留程序化生成器和旧渲染器兜底。

## 8. 分阶段实施

视觉方向已确定，阶段门用于控制回归风险，不再用于决定是否采用 Pixi。每阶段都应留下可运行版本；Canvas 2D 回退在跨平台验收前保留。

### P0 迁移底座与基线

- 固定当前画面、交互、窗口尺寸、透明 alpha、减少动态和帧耗时基线；
- 建立 `TankRenderer` / `SceneModel` 最小接口，并把当前 Canvas 绘制包进 `Canvas2DRenderer`；
- 接入 PixiJS v8、WebGL2 初始化、上下文失败回退和开发期 renderer 参数；
- 生产仍默认 Canvas 2D，确保底座接入不改变用户体验。

### P1 参考图风格主场景

- 建立 L0–L13 场景层、纹理注册表和新旧资产兼容加载；
- 优先完成远景岩壁、水体、暖沙岛、光束和焦散等背景骨架；
- 以高密度分层素材替换现有整体礁石构图，继续使用 320×280 SceneUnit 和现有交互命中；
- 做出主鱼与守护龙的风格样张，确认边缘像素密度、比例和光源方向后再铺开物种。

验收：参考图的冷暖关系、景深、光束和像素密度能够在运行画面中辨认；角色与背景风格一致；桌宠透明区域不被背景或特效填充。

### P2 角色、造景与交互状态迁移

- 将居民、自定义物种、龙前后层、造景、鱼食和天气接入 Pixi；
- `Pond` 继续负责行为和物理，通过 `SceneModel` 提供位置、朝向、帧和层级；
- 继续保留现有 Canvas 实现作为回退，直到功能和平台回归完成。

验收：居民增删、投喂、遮挡、天气、夜色、硬件状态和减少动态行为一致；领域层不导入 Pixi 类型；纹理释放有界。

### P3 视觉打磨与默认切换

- 增加局部水体扰动、焦散、深度明暗和事件级辉光；一次调一个效果，避免整幅模糊；
- 完成 `high` / `balanced` / `performance` 档位与 `reducedMotion` 处理；
- 完成 macOS、Windows Tauri 透明窗口验证后，将 Pixi 设为默认，Canvas 2D 保留回退。

验收：像素边缘、透明区域、HUD 可读性和交互均正常；持续动画 p95 帧耗时不高于 16.6ms；隐藏窗口停止渲染；无上下文丢失白屏和明显启动退化。

## 9. 测试与性能验收

### 9.1 自动测试

- **领域单测**：`buildSceneModel()` 的排序、朝向、栖位隐藏、龙前后层和粒子数据；
- **浏览器回归**：保留现有鱼缸交互测试，新增 `data-renderer` 断言、WebGL 不可用回退测试、透明角落 alpha 检查、夜色不污染透明像素检查；
- **视觉回归**：固定随机种子、时间、硬件快照和居民配置，分别生成桌宠/标准/客户端、昼/夜、有水/无水截图；GPU 差异使用区域和容差比对，不能只靠总像素相似度；
- **上下文恢复**：模拟 `webglcontextlost`，确认自动降级、鱼缸状态不重置、重新加载后无重复节点；
- **资源生命周期**：反复切换居民、造景和自定义物种，确认纹理数量有界，`destroy()` 后不保留 RAF、监听器和 GPU 资源。

### 9.2 性能门槛

在现有参考 macOS 设备与一台 Windows 设备上记录 Canvas 2D 基线，再与 Pixi 对比：

- 持续动画时每帧 JS + 提交耗时 p95 不超过 16.6ms，且不明显高于 Canvas 2D 基线；
- 窗口隐藏、收起或进入 `shelved` 后停止渲染与动画；
- 静态层缓存命中时，不重复执行礁石、柱子和背景的程序化绘制；
- 透明桌宠的空闲 GPU/内存占用不得因启用沉浸背景或全屏 Shader 而上升；
- 首屏启动增加时间单独记录，Pixi 只在鱼缸视图按需加载。

### 9.3 视觉验收

1. 1× 透明桌宠与 2× 标准鱼缸均保持最近邻、硬边、整数像素，无 1px 边缘发灰；
2. 角色、柱子、石洞、海草的遮挡顺序与当前一致；
3. 夜色、温度、压力效果不会把桌面透明区域染成蓝色或灰色；
4. 水体、焦散和光束在静态对比图中确实增加层次，但角色剪影和 HUD 可读性不下降；
5. `reducedMotion` 下不出现持续折射、光束扫动或高频粒子。

## 10. 风险与处理

| 风险 | 影响 | 处理 |
| --- | --- | --- |
| Canvas 2D 与 Pixi 两套实现长期漂移 | 修一个 bug 要改两遍，测试结果不一致 | 两者共同消费 `SceneModel`；P1 后新视觉只进 Pixi，Canvas 2D 只保底 |
| `source-atop`、裁剪、混合模式语义不同 | 透明窗口出现底边或夜色污染 | 先做 alpha-aware 过渡 Shader 和专门透明测试，再替换为 LUT |
| Shader/滤镜软化像素 | 画面失去像素画工艺感 | 只在低分辨率纹理上做效果；角色不任意旋转；最终整数最近邻显示 |
| WKWebView 与 WebView2 的 WebGL 行为差异 | 某一平台黑屏、透明异常或性能差 | WebGL2 基线、启动探测、上下文丢失降级、双平台真机验收 |
| 龙仍由 CPU 逐像素光栅化 | 迁移后主要耗时仍在龙层 | P1 允许裁剪后上传动态纹理；P2 后再评估部件化，不与引擎迁移捆绑 |
| 包体与首屏变慢 | 设置页等非鱼缸窗口也加载 Pixi | 仅在鱼缸/客户端视图动态导入；统计 chunk 与首屏时间 |
| 资产规格漂移 | 旧 25 槽清单与 v4 设计并存，加载器频繁改动 | 用 `manifest-loader.ts` 归一化到内部资源描述，渲染器只认统一结构 |

## 11. 当前建议与待决事项

以下事项按实施进展逐项确认：

1. **美术网格**：按 v4 方案保留 SceneUnit 320×280，新增 640×560 母版与 320×280 compact LOD；先迁移场景背景和主角样张，避免母版直接非整数缩小。
2. **龙的处理节奏**：建议先使用 CPU 光栅化 + 动态纹理兼容，完成引擎迁移后再拆部件，避免同时改龙骨和渲染栈。
3. **是否引入骨骼运行时**：本方案不包含 Spine/Rive；先用自研时间轴和 Pixi Sprite 完成常见动作，确认确有复杂蒙皮需求后再加。
4. **WebGPU**：不在首版启用。只有 WebGL2 路径稳定且跨平台数据证明存在瓶颈时再做能力探测与增量实现。

当前推荐顺序是：**P0 建立 Pixi 渲染底座 → P1 按参考图重做场景背景与主角样张 → P2 迁移居民和交互场景 → P3 视觉打磨并切为默认**。风格方向已经确定，分阶段验收用于控制实现质量和回归风险。
