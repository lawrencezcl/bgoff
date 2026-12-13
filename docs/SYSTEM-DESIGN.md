# BGOff 系统设计与技术设计（SYSTEM-DESIGN）

| 项 | 内容 |
|---|---|
| 产品 | BGOff（bgoff.app） |
| 版本 | v1.0（2026-12-13） |
| 状态 | 待评审 → 开发 |
| 文档范围 | 总体架构、模块划分、关键技术方案、目录与构建、测试方案、部署设计、风险表 |
| 关联文档 | `docs/PRD.md`（需求与 AC）、`docs/UI-DESIGN.md`（视觉与交互规范）、`site/index.html`（现稿基线） |
| 托管目标 | Cloudflare Pages · 自定义域 bgoff.app · **纯静态 / 零后端 / 零数据库** |

---

## 0. 设计原则（全文档的最高约束）

1. **零后端、零数据库、零上传**：任何用户图片字节（输入、输出、缩略图）永不经过网络。服务器只存在静态文件分发一种职责。
2. **隐私声明必须可工程验证**："Photos never leave your device" 不是文案，而是可被测试断言的架构性质（E2E 请求日志断言 + CSP 白名单双重保障）。
3. **宁失败不缩水**：输出尺寸精确等于输入尺寸（P0-3 AC1）；质量/尺寸不可妥协，超出能力时走显式错误路径而非静默降采样。
4. **简单优先**：不引入框架、不引入构建管线（见 §4）；所有复杂度只花在"模型加载 / 内存 / 离线"三个真难点上。
5. **第三方域收敛**：M0 允许 jsDelivr + @imgly 数据 CDN 两个第三方域；M1 全部收敛到 bgoff.app 同域，CSP 收窄为 `default-src 'self'`，使"零第三方请求"隐私声明完全成立。
6. **单一引擎抽象**：`core/engine` 是唯一接触 @imgly/onnxruntime 的模块，引擎可整体替换（许可风险、质量风险的逃生通道，见 §7）。

里程碑记号约定：**M0** = 现状（双页草稿已上线）；**M1** = D+7（五页 + 隐私/SEO 补齐 + 模型自托管决策）；**M2** = D+14（批量 + 历史 + PWA）。设计按 M2 终态给出，M0/M1 差异逐节标注。

---

## 1. 总体架构

### 1.1 架构总览（文字版）

```
用户浏览器（所有计算发生地 · 图片零上传）
│
├── pages —— 5 × 预渲染 HTML（SEO 内容直接内联在 HTML 里，不依赖 JS 渲染）
│     ├── index.html                 → 控制器 assets/js/pages/index.js
│     ├── batch.html（P1）           → 控制器 assets/js/pages/batch.js
│     ├── remove-bg-alternative.html → 纯内容页，无 JS
│     ├── privacy.html               → 纯内容页，无 JS
│     └── about.html                 → 纯内容页，无 JS
│
├── ui 模块层（只操作 DOM/状态，不接触模型）
│     ├── dropzone  状态机：default→hover→dragover→processing→result/error/unsupported
│     ├── progress  两阶段进度（模型下载 / 推理）+ aria-live 状态行
│     └── result    预览 canvas（棋盘底）/ 下载 / 背景切换按钮组
│
├── core 模块层（唯一接触推理技术栈的层，Node 环境可单测）
│     ├── engine   isSupported() / load(progress) / remove(bitmap, progress)
│     │      │  M0：动态 import jsDelivr 上的 @imgly（import map 解析裸说明符）
│     │      │  M1：同域 vendored bundle（tools 一次性 esbuild 产物入库）
│     │      ▼
│     │   @imgly/background-removal@1.7.0（精确锁定版本）
│     │      ▼
│     │   onnxruntime-web@1.21.0 → WASM(SIMD) → IS-Net ONNX 权重（~40MB，端内推理）
│     └── image    格式嗅探 / 上限校验 / 解码 / 降采样 / PNG 导出 / 文件命名
│
├── bg/compositor  transparent / white / 纯色 / 自定义图 合成（仅重绘，永不重推理）
├── batch（P1）     并发=1 串行队列（≤20 张）+ fflate 客户端 ZIP
└── storage/history（P1）IndexedDB LRU（30 条 / 50MB）本地历史

数据与缓存（全部在用户设备上）
├── Cache Storage「bgoff-models-v{N}」  模型资源（SW 运行时预缓存 → 二访断网可用）
├── Cache Storage「bgoff-shell-v{N}」   app shell（HTML/CSS/JS/图标/manifest）
├── IndexedDB「bgoff-history」          最近 30 条处理记录（缩略图 + 结果 blob）
└── localStorage「bgoff:bgMode」等      UI 偏好（privacy 页存储透明表数据源）

外部网络（仅 HTTPS GET 静态资源；无任何图片数据出站）
├── Cloudflare Pages CDN ── HTML / CSS / JS / 图标 / og.png / manifest / sw.js / robots / sitemap
│                            （M1 起模型也在此：/assets/model/v1/*）
├── jsDelivr（仅 M0）────── @imgly/background-removal@1.7.0 库 JS + onnxruntime-web@1.21.0
└── @imgly 数据 CDN（仅 M0）─ 模型权重（v1.7 默认 publicPath，staticimgly.com）
                              ▲ 注意：现稿未显式设置 publicPath，模型实际来自该数据 CDN
                                而非 jsDelivr；M0 的第三方域是这两处，M1 全部收敛到 bgoff.app
```

**核心数据流（主路径，无一步经过服务器）**：

```
File/Blob ──createImageBitmap──▶ 校验(类型/大小/像素) ──▶ engine.load(模型进度)
──▶ engine.remove(bitmap) ──▶ 前景 ImageBitmap(全尺寸透明)
──▶ compositor(背景模式) ──▶ canvas ──▶ toBlob('image/png') ──▶ a[download] 本地保存
```

### 1.2 资产与模型加载链路

**M0（现状）**：

1. 页面 `<head>` 内置 **import map**：`onnxruntime-web` → `jsDelivr ort@1.21.0/dist/ort.min.mjs`（精确版本号，禁止 `^`/`latest` 浮动）。
2. 用户提交图片后，控制器才动态 `import()` jsDelivr 上的 `@imgly/background-removal@1.7.0/dist/index.mjs`——模型库不进首屏（PRD NFR：首屏 JS ≤60KB gzipped）。
3. `removeBackground()` 内部以默认 publicPath 从 @imgly 数据 CDN 拉取模型权重与 WASM 资源（~40MB），`progress` 回调聚合成 0–100% 总进度（见 §3.1）。
4. onnxruntime-web 编译 WASM 实例（CSP 需 `script-src 'wasm-unsafe-eval'`），IS-Net 在端内完成分割。
5. 二访复用：jsDelivr/数据 CDN 均发 `immutable` 长缓存头 → 命中浏览器 HTTP 缓存，Network 面板 0 模型请求（P0-1 AC2）；M2 的 Service Worker 再加一层 Cache Storage 硬保证（§3.1）。

**M1（自托管，目标态）**：

1. 模型权重 + onnxruntime-web 运行时 + @imgly 库代码一次性 vendor 到 `site/assets/model/v1/`（生成脚本 `tools/vendor-engine.mjs`，产物**入库**，部署目录保持"纯静态、无构建"性质）。
2. import map 移除；`engine.load()` 改为加载同域 bundle，`config.publicPath = '/assets/model/v1/'`。
3. 收益：消除两个第三方单点（PRD 风险表）；CSP 收窄为 `default-src 'self'`；Safari 15（不支持 import map）通过预打包 bundle 原生支持，无需 es-module-shims。

**Safari 15 兼容补丁（仅 M0）**：import map 需 Safari 16.4+。M0 期间 vendor 一份 `es-module-shims`（~12KB，async 加载，原生支持的浏览器自动 no-op）兜底；M1 移除。

### 1.3 为什么不需要后端

| 论点 | 说明 |
|---|---|
| 计算已在端内 | 分割推理由 WASM/ONNX 在浏览器完成，服务器的职责只剩下"分发文件"——这正是 CDN 的本职 |
| 零边际成本 | 每个用户只消耗一次约 40MB 静态下载（且被浏览器/边缘缓存吸收），Cloudflare Pages 免费档无带宽计费，流量型爆款不会击穿成本 |
| 零数据合规面 | 不收集任何个人数据、无 Cookie、无账号 → GDPR/CCPA 义务趋近于零，无 consent 弹窗（P0-5 AC2），隐私承诺可写进产品而非法律文本 |
| 无状态 = 无运维 | 没有会话、没有队列、没有数据库连接池；故障域缩小为"CDN 是否可达 + 第三方模型源是否可达"两个布尔量，M1 后只剩前者 |
| 窗口期匹配 | 7 天收录窗口内，静态站的部署/回滚/压测复杂度最低，一人可维护 |
| P2 API 的位置 | 付费 API（P2-1）是独立的服务端项目，与工具站在域名路径、代码库、隐私声明上**物理隔离**（PRD P2-1 AC3），不改变本文档"工具站零后端"的架构事实 |

### 1.4 关键架构决策记录（ADR 摘要）

| # | 决策 | 理由 | 被否备选 |
|---|---|---|---|
| ADR-1 | 纯静态零后端，Cloudflare Pages | §1.3 全部论点 | Vercel/Netlify（无决定性差异，Pages 边缘网络 + 免费 Immutable 缓存策略更贴合） |
| ADR-2 | @imgly@1.7.0 精确锁定 + engine 接口抽象 | 现稿已验证可用；引擎可整体替换以对冲许可/质量风险（§7） | 直接调 onnxruntime-web 自管模型（工程量×3，窗口期内不值） |
| ADR-3 | 无构建管线，vendor 产物入库（§4） | 5 页静态站，Vite 收益低；部署目录=源码目录，杜绝产物漂移 | Vite MPA（依赖管理收益被构建心智成本抵消，见 §4.1 对比表） |
| ADR-4 | M1 模型自托管同域 | 消除单点 + CSP 收窄 + 隐私声明成立 + Safari 15 | 继续 jsDelivr（单点故障=核心功能瘫痪） |
| ADR-5 | SW 只做缓存、不做逻辑 | 缓存策略失败可降级为纯 HTTP 缓存，风险面最小 | 在 SW 内做 A/B、请求改写（违反"简单优先"） |
| ADR-6 | 批量并发=1 串行 | WASM 线性内存单实例 + 移动端内存压力；串行已满足 100s/20张 预算（P1-1 AC5） | 并发 2–3（峰值内存×2~3，iOS 必 OOM，吞吐收益≈0——瓶颈在模型单次推理） |
| ADR-7 | 导出宁失败不缩水 | P0-3 AC1 尺寸精确一致是产品承诺；超限走 §4.4 错误文案 | 自动降采样导出（违背核心卖点 "Full-Size Download"） |

---

## 2. 模块划分

### 2.1 依赖关系图（单向依赖，禁止反向）

```
pages/index.js ──┬─▶ ui/dropzone ──┐（事件回调）
                 ├─▶ ui/progress  ├─▶ app 控制器（页面内组装）
                 ├─▶ ui/result ───┤        │
                 ├─▶ core/engine ◀┘        │
                 ├─▶ bg/compositor ◀───────┤
                 └─▶ storage/history       │
                                           ▼
pages/batch.js ──▶ batch/queue ──▶ core/engine + core/image + bg/compositor（toBlob）
                                    └────▶ core/image（校验/解码/导出/命名）

依赖规则：
  core 不 import ui/batch/storage   → core 可在 Node(vitest) 中脱离 DOM 测试
  ui   不 import batch/storage      → ui 只被页面控制器组装
  所有模块只 import core，不直接 import @imgly/onnxruntime
  纯内容页（alternative/privacy/about）无 JS 依赖
```

### 2.2 core/engine —— 模型加载与抠图引擎封装

**职责**：唯一接触 @imgly / onnxruntime-web 的模块。封装：WASM 特征检测、模型单飞加载（并发去重）、进度聚合、推理调用、资源释放、可替换引擎配置。M0/M1 差异全部封在这一模块内。

```ts
// assets/js/core/engine.js
export type Phase = 'model' | 'infer';
export type EngineProgress = (phase: Phase, percent: number) => void; // percent: 0–100

export interface EngineConfig {
  publicPath: string;            // 模型资源根：M0=@imgly 数据 CDN；M1='/assets/model/v1/'
  device?: 'cpu' | 'gpu';        // WebGPU feature-detect 通过时才允许 'gpu'
}

export interface RemoveResult {
  bitmap: ImageBitmap;           // 全尺寸透明前景（调用方负责 close()）
  width: number;
  height: number;
}

export interface BackgroundRemovalEngine {
  isSupported(): boolean;        // WebAssembly.instantiate + createImageBitmap + OffscreenCanvas(可降级)
  /** 幂等 + 单飞：并发调用共享同一次加载；失败后可重入 */
  load(onProgress?: EngineProgress): Promise<void>;
  remove(input: ImageBitmap, onProgress?: EngineProgress): Promise<RemoveResult>;
  dispose(): void;
}

export function createEngine(cfg: EngineConfig): BackgroundRemovalEngine;
```

实现要点：
- `load()` 单飞：内部 `Promise` 缓存，N 个并发请求等待同一个加载任务（防止双下载 80MB）。
- 进度聚合：@imgly 的 `progress(key, cur, tot)` 按 key 分文件记录，输出 `Σcur / Σtot` 总进度（修正现稿按单文件比例跳变的缺陷）。
- `remove()` 前后对输入 bitmap 只读；调用方（ui/batch）负责 `close()`，engine 不持有引用。
- 引擎内部不访问 DOM（`document`），仅用 `fetch/Worker/WASM`——保证 vitest 可测。

### 2.3 core/image —— 图片校验、解码、导出

**职责**：格式嗅探（magic bytes，不信扩展名/MIME）、PRD 上限校验、解码、预览降采样、全尺寸 PNG 导出、下载命名。

```ts
// assets/js/core/image.js
export const LIMITS = {
  maxFileBytes: 30 * 2 ** 20,   // P0-1 AC5
  maxLongEdge: 8000,            // P0-1 AC5
  previewLongEdge: 1400,        // 预览 canvas 上限（iOS Safari 内存护栏，§3.2）
} as const;

export type RejectReason = 'unsupported-format' | 'too-large-file' | 'too-large-pixels';
export class ImageRejected extends Error { reason: RejectReason }

/** magic bytes 嗅探：JPEG(FF D8 FF) / PNG(89 50 4E 47) / WebP(RIFF..WEBP)；其余 null */
export async function sniffType(file: Blob): Promise<'jpeg' | 'png' | 'webp' | null>;

/** 校验+解码。顺序：sniff → 文件大小 → createImageBitmap → 像素上限；违反即 throw ImageRejected */
export async function decode(file: Blob): Promise<{ bitmap: ImageBitmap; width: number; height: number }>;

/** 预览位图：长边压到 previewLongEdge（仅显示用，导出不用它） */
export function makePreview(bitmap: ImageBitmap, longEdge?: number): ImageBitmap;

/** 全尺寸 PNG 导出。surface 由 compositor 产出；导出后由调用方立即回收 surface */
export async function toPngBlob(surface: CanvasImageSource): Promise<Blob>;

/** P0-3 AC3：`bgoff-cutout-{宽}x{高}.png` */
export function resultFilename(w: number, h: number): string;
```

### 2.4 ui —— dropzone 状态机、进度、结果区

**职责**：把 UI-DESIGN §2.5/2.6/2.7 的视觉与 ARIA 规范落成三个无业务逻辑的控件；对外只暴露状态与事件回调。

```ts
// assets/js/ui/dropzone.js
export type DropzoneState =
  | 'default' | 'hover' | 'dragover' | 'processing'
  | 'result' | 'error' | 'unsupported';

export interface DropzoneCallbacks {
  onFile(file: File): void;          // 点击/拖放/粘贴 三入口统一收敛
  onMultiFile(files: File[]): void;  // P0 取第一个 + 提示；P1 交批量页
  onRetry(): void;                   // error 态的 [Retry]
}

export class DropzoneController {
  constructor(root: HTMLElement, cb: DropzoneCallbacks);
  setState(s: DropzoneState, detail?: { message?: string; actions?: 'retry' | 'try-another' }): void;
  destroy(): void;
}
```

状态机转移表（实现与测试共同依据）：

```
boot ── engine.isSupported() === false ──▶ unsupported（终态，文案 §4.4 表）
default ⇄ hover（pointerenter/leave）
{default,hover} ──window dragover──▶ dragover（dropzone 高亮；未悬停 dropzone 时全页蒙层）
dragover ──dragleave──▶ 原状态
dragover ──drop──▶ onFile → processing
default ──click / Enter / Space──▶ 文件选择器 ──change──▶ onFile
任意非 unsupported 态 ──paste(Ctrl/Cmd+V)──▶ onFile
window 级 dragover/drop 永远 preventDefault（防浏览器直接打开图片，P0-2 AC3）
processing ──成功──▶ result    processing ──失败──▶ error
error ──[Retry]──▶ processing  result/error ──[New image]──▶ default
```

```ts
// assets/js/ui/progress.js
export interface ProgressUI {
  setPhase(p: 'idle' | 'model' | 'infer' | 'done'): void; // 切换 §4.2 两阶段文案
  setPercent(n: number | null): void;                     // null = 不确定态（推理无进度）
  setMessage(text: string): void;                         // aria-live="polite" 状态行
  reset(): void;
}
export function createProgressUI(el: HTMLElement): ProgressUI;
```

```ts
// assets/js/ui/result.js
export class ResultView {
  /** 展示结果：预填 aspect-ratio 占位（CLS=0），预览 canvas 长边 ≤1400px */
  show(fg: ImageBitmap, statusText: string): void;
  /** 仅重绘（bg/compositor），不重推理；300ms 淡入 */
  setMode(mode: BgMode): void;
  focusDownload(): void;                       // UI §5.2：结果出现焦点移至 Download
  onDownload(cb: (name: string, blob: Blob) => void): void; // 下载后 "✓ Saved" 800ms 反馈
  reset(): void;                               // New image：回到 dropzone default
}
```

### 2.5 bg/compositor —— 背景合成

**职责**：把全尺寸透明前景 + 背景模式合成为导出画布；纯函数式（无 DOM 查询、无事件），像素级可单测。

```ts
// assets/js/bg/compositor.js
export type BgMode =
  | 'transparent' | 'white'
  | { kind: 'solid'; color: string }                                  // P1-2：8 预设 + picker
  | { kind: 'image'; bitmap: ImageBitmap; fit: 'cover' | 'contain' }; // P1-2：自定义背景图

/**
 * 返回全尺寸（= fg 尺寸）合成结果画布。
 * target 可传入复用的 OffscreenCanvas/隐藏 canvas（batch 导出路径）；
 * 不传则每次新建（index 单张路径，调用方用完即弃）。
 */
export function composite(fg: ImageBitmap, mode: BgMode,
                          target?: OffscreenCanvas | HTMLCanvasElement): CanvasImageSource;

/** P0-4 AC2：白底 = 先填纯白 RGB(255,255,255)（不透明），再铺前景 */
```

约束：`composite` 只做 `fillRect + drawImage`，零网络、零模型调用——这是 P0-4 AC1（300ms 切换、无新推理）的结构性保证。

### 2.6 batch —— 批量队列（P1）

```ts
// assets/js/batch/queue.js
export type ItemStatus = 'pending' | 'processing' | 'done' | 'failed';
export interface QueueItem {
  id: string; file: File; name: string;
  status: ItemStatus; progress: number;      // 0–100
  error?: string;                            // §4.4 表文案
  result?: { blob: Blob; width: number; height: number }; // PNG blob（离堆存储）
}

export interface BatchQueueOptions {
  maxItems?: number;        // 默认 20（P1-1 AC4）
  concurrency?: 1;          // 字面量类型：架构上锁死串行（ADR-6）
  onItemChange?(item: QueueItem): void;
}

export class BatchQueue {
  constructor(engine: BackgroundRemovalEngine, opts?: BatchQueueOptions);
  add(files: File[]): { accepted: File[]; rejected: number }; // 超 20 拒绝，返回拒绝数供提示
  retry(id: string): void;   // P1-1 AC2：单张重试，不影响其他
  remove(id: string): void;  // × 移除（释放该项资源）
  /** fflate 流式 Zip（level 0 store，PNG 已压缩）；文件名 bgoff-batch-{YYYYMMDD}.zip */
  zipAll(): Promise<Blob>;
  retainedBytes(): number;   // 内存护栏：Σ已保留 PNG blob 字节数
  dispose(): void;           // 页面卸载/清空：close 位图、丢引用
}
```

**职责边界**：queue 只管调度与状态；解码校验委托 `core/image`，推理委托 `core/engine`，导出委托 `bg/compositor`，ZIP 打包委托 `assets/js/batch/zip.js`（fflate 薄封装，便于 mock 测队列）。

### 2.7 storage/history —— IndexedDB 本地历史（P1）

```ts
// assets/js/storage/history.js
export interface HistoryEntry {
  id: string;            // uuid
  ts: number;            // 时间戳（LRU 依据）
  width: number; height: number;
  thumb: Blob;           // 256px WebP
  result: Blob;          // 全尺寸透明 PNG
}

export class HistoryStore {
  /** 打开失败（隐私模式/配额）返回 null → UI 静默禁用 + 一行说明（P1-3 AC3） */
  static async open(): Promise<HistoryStore | null>;
  /** 写入后执行 LRU：>30 条 或 总量 >50MB 时按 ts 淘汰最旧（P1-3 AC1） */
  add(entry: HistoryEntry): Promise<void>;
  list(limit?: number): Promise<HistoryEntry[]>;   // ts 降序
  get(id: string): Promise<HistoryEntry | undefined>;
  /** 回看：返回 blob 直接恢复到结果区（P1-3 AC2，不重推理） */
  clear(): Promise<void>;
}
```

数据库：`bgoff-history` v1，object store `results`（keyPath `id`，索引 `ts`）。容量账本持久化在 store 内 meta 记录，避免全表扫描求和。

### 2.8 pages —— 五个页面与控制器

| 页面 | JS 组成 | 使用的模块 | 说明 |
|---|---|---|---|
| `index.html` | `assets/js/pages/index.js`（控制器，组装 ui/core/bg/storage） | dropzone, progress, result, engine, image, compositor, history(P1) | 主转化路径；含 Recent 横条（P1） |
| `batch.html`（P1） | `assets/js/pages/batch.js` | batch/queue, engine, image, ui 子集 | 队列列表 + sticky 操作条 |
| `remove-bg-alternative.html` | 无 JS | — | 纯内容 SEO 页，正文直接内联 HTML |
| `privacy.html` | 无 JS | — | 存储透明表静态列出 §3.6 全部键名 |
| `about.html` | 无 JS | — | 纯内容页 |

控制器模式：HTML 不含内联脚本（CSP `script-src` 无 `unsafe-inline`，§6.2），每页 `<script type="module" src="/assets/js/pages/*.js">` 一行接入；控制器只做"组装与路由回调"，业务规则全部下沉模块。

---

## 3. 关键技术方案

### 3.1 模型加载缓存策略（二访断网可用 + 失败降级）

**目标**：P0-1 AC1（首访总进度）、AC2（二访 0 模型请求且 ≤5s）、AC3（断网二访全流程可用）；M2 PWA AC2（离线可用）。

**三层缓存（逐层加强，失败自动落回下一层）**：

| 层 | 机制 | 生效条件 | 覆盖 |
|---|---|---|---|
| L1 HTTP 缓存 | 模型资源响应 `Cache-Control: public, max-age=31536000, immutable`（jsDelivr 天然满足；M1 自托管在 `_headers` 中声明） | 所有浏览器 | 二访通常 0 请求，但可被隐私模式/磁盘回收清掉 |
| L2 Cache Storage 运行时缓存 | SW `models-v{N}` 缓存组，cache-first：`fetch` 事件命中缓存直接回，未命中回源并**回填缓存** | SW 可注册（Chrome/Edge/Firefox；Safari 11.1+） | 硬保证二访 0 请求 |
| L3 显式预热 | 首次推理**成功后**，控制器 `postMessage({type:'PRECACHE_MODELS'})` 给 SW，SW 按清单（`tools/gen-precache.mjs` 生成的模型 URL 清单，含内容 hash）逐一 `cache.addAll` | 同 L2 | 断网可用性的确定性时刻：用户成功抠过一张图，即获得离线能力（PWA AC2 语义） |

**SW 路由策略**（M2）：

```
请求                                    策略
─────────────────────────────────────  ─────────────────────────────────────
/assets/model/**                       cache-first（永久，版本号换缓存组名）
/_assets/**（hash 命名的 JS/CSS/图标）   cache-first（immutable）
/*.html、导航请求                       network-first(3s 超时) → 缓存回退 → 离线兜底页
                                       （保证 M2 PWA AC3：新版本下次访问即被取到，静默更新）
sw.js / manifest.webmanifest            永不缓存（no-store，保更新通道）
```

**版本化与更新协议**：缓存组名带版本 `bgoff-models-v7`；部署新版 → sw.js 内容变化 → 新 SW `install` 预编译新 shell 缓存 → `skipWaiting` + 旧缓存组 `activate` 时 `caches.delete()` 清理；页面监听 `controllerchange` 静默刷新（无用户感知，PWA AC3）。模型文件内容变化 = 目录版本号 `v{N}` 变化 = 旧组整体废弃，杜绝新旧混用。

**失败降级链**：

```
模型 fetch 失败
 ├─ 有部分缓存（Cache Storage/HTTP）→ 尝试继续（@imgly 分文件加载，命中文件可用）
 ├─ 完全失败 → UI：§4.4 表「We couldn't download the AI model…」+ [Retry]（进度条重置）
 ├─ 断网且无缓存 → 「You're offline and the AI model isn't cached yet…」+ [Retry]
 ├─ SW 注册失败/不支持 → 静默降级为 L1 HTTP 缓存（功能不受损，仅离线保证缺失；
 │   隐私模式 Safari 下 SW 也受限，核心流程不受影响——与 P1-3 AC3 同一降级哲学）
 └─ jsDelivr/数据 CDN 故障（M0）→ 同上错误路径；M1 后该风险随自托管消失（§7 R1）
```

### 3.2 内存策略（大图 / iOS Safari OOM 防护）

**上限闸门（先于一切解码成本，P0-1 AC5）**：

```
文件 > 30MB（file.size）        → 拒绝：「That file is {N} MB — please use an image under 30 MB.」
magic bytes 非 JPEG/PNG/WebP    → 拒绝：§4.4 格式文案
解码后长边 > 8000px             → 拒绝：§4.4 像素文案
```

**双画布结构（预览小画布 + 导出大画布分离）**：

```
推理输出 ImageBitmap（全尺寸，如 3024×4032 ≈ 12.2M px）
   ├── 预览路径：makePreview(长边≤1400) → DOM <canvas>（≤1400×1050 ≈ 1.5M px）
   │             iOS Safari 历史画布面积上限 16.7M px，预览画布远低于红线 → 不 OOM、滚动流畅
   └── 导出路径：composite(fg全尺寸) → 一次性 OffscreenCanvas → toBlob → 立即丢弃画布
                 12.2M px < 16.7M px 红线（8000px 长边拒绝线兜底：最坏 8000×8000 由
                 §4.4 OOM 文案兜住——宁失败不缩水，ADR-7）
```

**生命周期纪律（谁申请谁释放，代码评审检查项）**：

| 对象 | 分配点 | 释放点 |
|---|---|---|
| 输入 ImageBitmap | `core/image.decode` | `engine.remove()` 返回后立即 `close()` |
| 结果 ImageBitmap | engine | 结果区 reset / 替换新图 / 页面卸载时 `close()` |
| 预览 ImageBitmap | `makePreview` | 同上（与结果一并） |
| 导出画布 | `composite`（每次新建） | `toBlob` resolve 后置 null（batch 路径复用单画布） |
| Object URL | 下载点击时创建 | `a.click()` 后 2s `revokeObjectURL` |

**其他措施**：`createImageBitmap` 让解码离开主线程；Safari 15 无 `OffscreenCanvas` 2D 时 feature-detect 退化为游离 `HTMLCanvasElement`（不插入 DOM，行为等价）；同一时刻全站只允许一个推理任务（单张页 `processing` 锁 + batch 并发=1）；历史记录只存 Blob（浏览器将 Blob 数据置于堆外磁盘/内存管理，不占 JS 堆）。

### 3.3 批量队列（并发=1 + fflate ZIP + 内存回收）

**调度**：`BatchQueue` 内部单 worker 循环：`pending` FIFO 出队 → 状态 `processing` → decode→engine.remove→composite→toPngBlob → `done`；任何异常 → `failed` + 记录 §4.4 对应文案 → **继续下一张**（P1-1 AC2 隔离失败）。`retry(id)` 将该项重置为 `pending` 入队尾。耗时预算：串行 20 张 ≤ 100s（P1-1 AC5），由 nightly E2E 基准脚本验证。

**内存回收**：

1. 每张完成后**立即** `close()` 输入/输出位图与预览位图，只保留 `{PNG blob, w, h, thumb}`——Blob 由浏览器堆外管理。
2. 预算护栏：`retainedBytes()` 汇总展示；>150MB 时操作条出现 warning 文案提示分批下载（不阻断）。
3. ZIP 打包用 **fflate 流式 `Zip` + `AsyncZipDeflate`（level 0，store）**：PNG 已是 deflate 压缩格式，二次压缩零收益纯耗 CPU；流式边读边写，避免 `zipSync` 把全部文件展开成 Uint8Array 的 2× 峰值内存。产物分片收集后 `new Blob(chunks)`，命名 `bgoff-batch-{YYYYMMDD}.zip`（P1-1 AC3）；条目名 = 原文件名主干 + `-bgoff.png`（重名自动加序号）。
4. 页面 `pagehide`/`dispose()`：close 所有位图、清队列、放弃未打包 blob。

### 3.4 PWA（manifest + Service Worker 策略）

**manifest.webmanifest**：`name/short_name: BGOff`；`start_url: /`；`display: standalone`；`theme_color`/`background_color: #0d1117`（PWA AC1）；图标 192/512 + `purpose:"any maskable"`；apple-touch-icon 180×180 + `apple-mobile-web-app-capable` meta（PWA AC4，iOS）。

**双缓存组**（与 §3.1 表一致）：`bgoff-shell-v{N}`（app shell：5 页 HTML、CSS、页面 JS、core/ui/bg 模块 JS、图标、OG 图——安装时 `addAll` 预缓存，manifest 由 `tools/gen-precache.mjs` 扫描 `site/` 生成、含内容 hash revision，构建脚本唯一职责在此）；`bgoff-models-v{N}`（模型，运行时 cache-first + 成功后预热，§3.1）。

**离线全流程**（PWA AC2）：二访断网 → shell 命中缓存 → 引擎命中 `models-v{N}` → 推理端内 → 历史 IndexedDB 本地 → 下载 blob URL。全程无网络请求失败点。

**iOS 特判**：iOS 不支持 `beforeinstallprompt`，安装入口以 about 页说明文字引导"添加到主屏幕"；SW 在 iOS Safari 16.4+ 稳定，15.x 下失败即走 L1 降级（§3.1）。

### 3.5 SEO / Schema.org 静态实现

**原则**：全部 SEO 承载物都是构建前就存在的静态文件，无 JS 渲染依赖——爬虫拿到的 HTML 即完整内容（同时是 LCP <2.5s 的根本保障）。

| 承载物 | 实现 | 校验 |
|---|---|---|
| 四件套 | 每页 `<head>` 手工维护唯一 title/description/canonical/OG 全家桶 + `twitter:card=summary_large_image`，按 PRD §4.2 表逐字落地 | `tools/check-seo.mjs`（CI）：解析 5 页 HTML 断言四件套存在且 canonical 互不重复 |
| JSON-LD | 静态内联：`/` → `WebApplication(offers.price:0)+Organization`；alternative → `Article+FAQPage+BreadcrumbList`（FAQ 一问一答与页面可见 FAQ 区块逐字映射）；privacy → `WebPage`；batch → `WebApplication`；about → `AboutPage+Organization` | Rich Results Test 0 error（发布前人工）；CI 校验 JSON-LD 语法合法 |
| sitemap.xml | 已存在；页面增删时同步 lastmod；上线 24h 内提交 GSC | CI 断言 sitemap URL ⊆ 实际页面集合 |
| robots.txt | 已存在，允许全部、指向 sitemap | — |
| 内链权重 | index footer → alternative 页（现稿已有）；alternative TL;DR 首 bullet / BGOff 小节 CTA 框 / FAQ 答案 → index（UI §3.2 的 3 处 CTA） | — |
| 内容保鲜 | alternative 页事实声明带 "Updated December 2026" 日期戳；竞品变动时更新正文 + lastmod（保鲜=排名保鲜） | 每月例行检查清单项 |
| 性能协同 | 零外部字体、系统栈、图片显式宽高/aspect-ratio 占位、模型库动态 import 不进首屏 → Lighthouse ≥90 的结构性条件 | Lighthouse CI（PR 门禁，性能/无障碍阈值） |

**无障碍即 SEO**：UI §5 的 ARIA/焦点/对比度规范全部落实（dropzone `role=button`、`aria-live` 状态行、`role=alert` 错误、progressbar 全量属性、跳转链接），axe-core 扫描进 E2E。

### 3.6 本地存储清单（privacy 页「存储透明表」的数据源）

| 存储 | 键/库 | 内容 | 清除方法 |
|---|---|---|---|
| localStorage | `bgoff:bgMode` | 上次背景模式（P0-4 AC3 状态保持） | 清站点数据 / History 区 Clear |
| IndexedDB | `bgoff-history` → `results` | 最近 30 条记录（缩略图+结果 blob，≤50MB，LRU） | 结果区/历史条「Clear history」 |
| Cache Storage | `bgoff-shell-v{N}` | app shell 静态资源 | 清站点数据 / SW activate 自动淘汰旧版 |
| Cache Storage | `bgoff-models-v{N}` | AI 模型资源（~40MB） | 清站点数据 / SW 版本升级自动淘汰 |
| Cookie / 追踪 | **无** | — | — |

---

## 4. 目录结构（最终 repo 树）与构建方案

### 4.1 选型：直接静态文件（无构建管线），vendor 产物入库

| 维度 | A：直接静态文件（选定） | B：Vite MPA |
|---|---|---|
| 部署物 | `site/` 目录即部署即源码，零转换、零漂移 | `dist/` 产物，需保证"产物=源码+构建"心智 |
| 依赖管理 | npm 仅 devDependencies（vitest/playwright/esbuild 进 `tools/`）；运行时依赖手工 vendor 单文件入库 | 正常 npm 依赖，自动 tree-shake |
| TS | 原生 JS + JSDoc 类型，`tsc --noEmit --checkJs` 静查 | 原生 TS |
| 压缩 | 无压缩（现稿 4KB + 模块约 25KB 原始 JS，远低于 60KB gz 预算，无需压缩） | 自动压缩 |
| SW 预缓存清单 | `tools/gen-precache.mjs` 小脚本（唯一自动化点） | vite-plugin-pwa |
| 引擎 vendor（M1） | 一次性 esbuild 产出 `engine.bundle.mjs` **入库**（此后不再跑） | 常规构建步骤 |
| 学习/心智成本 | ≈0；一人 7 天窗口期最优 | 需维护配置、插件版本 |
| 主要风险 | vendor 更新需手动纪律（用 E2E 版本锁定测试对冲） | 构建产物与 Pages 配置耦合、本地环境问题 |

**结论（ADR-3）**：选定 **A**。本站没有框架、没有 JSX、没有按需加载的路由树、首屏 JS 量极小——Vite 的核心收益（打包、HMR、代码分割）在 5 个静态页上无处兑现；而"部署目录=源码目录"消除了整个类别的发布事故。唯一真正的自动化需求（SW 预缓存 hash 清单、M1 引擎打包）用两个 `tools/` 小脚本解决，产物入库，管线保持"随时可删"状态。**切换 Vite 的触发条件**（写入未来评审）：引入 P2 多语言页面矩阵、TS 全面迁移、或 JS 量超过 60KB 预算需要压缩/分割时。

### 4.2 最终 repo 树

```
removebg-alt/
├── docs/
│   ├── PRD.md
│   ├── UI-DESIGN.md
│   └── SYSTEM-DESIGN.md              ← 本文档
├── keywords/
│   └── keyword-plan.md
├── content/                          # alternative/privacy/about 长文草稿（发布前人工搬运进 HTML）
├── tools/                            # 全部为一次性/低频脚本，产物入库，不参与部署
│   ├── vendor-engine.mjs             # M1：esbuild 把 @imgly+ort+模型清单打包为同域产物 → site/assets/
│   ├── gen-precache.mjs              # M2：扫描 site/ 生成 sw.js 预缓存清单（含内容 hash）
│   ├── check-seo.mjs                 # CI：四件套/canonical 唯一性/sitemap 一致性/JSON-LD 语法
│   └── check-contrast.mjs            # CI：新增 token 对比度 ≥4.5:1 校验（UI §5.1）
├── site/                             # ★ Cloudflare Pages 部署根（直接上传此目录）
│   ├── index.html                    # 工具页（M0 已有，M1 按 UI 规范重构）
│   ├── remove-bg-alternative.html    # 对比页（M0 已有）
│   ├── privacy.html                  # M1
│   ├── about.html                    # M1
│   ├── batch.html                    # M2
│   ├── 404.html
│   ├── robots.txt  sitemap.xml
│   ├── _headers                      # 安全头 + 缓存策略（§6.2）
│   ├── manifest.webmanifest          # M2
│   ├── sw.js                         # M2（预缓存清单由 tools/gen-precache.mjs 注入）
│   ├── og.png                        # 1200×630 ≤300KB
│   ├── favicon.svg
│   ├── icons/                        # icon-192.png / icon-512.png / maskable-512.png / apple-touch-icon.png
│   ├── assets/
│   │   ├── css/
│   │   │   ├── base.css              # tokens + header/footer/按钮/徽章（全站）
│   │   │   ├── tool.css              # dropzone/进度/结果区/棋盘底
│   │   │   ├── content.css           # 长文页/对比表/存储透明表
│   │   │   └── batch.css             # 队列列表/sticky 操作条（M2）
│   │   ├── js/
│   │   │   ├── core/engine.js  core/image.js
│   │   │   ├── ui/dropzone.js  ui/progress.js  ui/result.js
│   │   │   ├── bg/compositor.js
│   │   │   ├── batch/queue.js  batch/zip.js          # M2
│   │   │   ├── storage/history.js                    # M2
│   │   │   ├── pages/index.js  pages/batch.js        # 页面控制器（HTML 唯一入口）
│   │   │   └── vendor/
│   │   │       ├── es-module-shims.min.js            # 仅 M0（Safari 15 import map 补丁）
│   │   │       ├── engine.bundle.mjs                 # M1：@imgly+ort 同域打包产物（入库）
│   │   │       └── fflate.esm.min.js                 # M2（npm dist 原样 vendor）
│   │   └── model/v1/                                 # M1：IS-Net 权重 + ort wasm（immutable）
│   └── samples/                      # 站内演示/对比页实测配图（可选）
├── tests/
│   ├── unit/                         # vitest：core/bg/batch/storage 纯逻辑
│   │   ├── image.test.js  compositor.test.js  queue.test.js
│   │   ├── history.test.js  seo.test.js  precache-manifest.test.js
│   └── e2e/                          # playwright
│       ├── fixtures/                 # 样例图：人像 / 商品图 / 3024×4032 合成大图 / 损坏文件
│       ├── tool-flow.spec.js         # 主路径 + 零上传断言（§5.3）
│       ├── batch.spec.js             # M2
│       └── offline.spec.js           # M2 PWA 离线
├── package.json                      # 仅 devDependencies：vitest / @playwright/test / esbuild / typescript(静查)
├── vitest.config.ts  playwright.config.ts  tsconfig.json(checkJs)
└── .github/workflows/ci.yml          # typecheck → unit → e2e(mock) →(nightly) e2e(real model)
```

### 4.3 质量门禁（CI 串联）

```
push/PR → tsc --checkJs → vitest 单测 → tools/check-seo.mjs → playwright(mock 引擎层)
nightly → playwright(真实模型, 含 ≤5s/≤100s 耗时基准 + 断网二访) + Lighthouse CI(性能≥90/无障碍≥95)
发布前  → BrowserStack 五端冒烟（PRD §4.4）+ Rich Results Test + 真机 iPhone SE
```

---

## 5. 测试方案

### 5.1 分层策略

| 层 | 工具 | 对象 | 环境 |
|---|---|---|---|
| 单测 | vitest | core/image、bg/compositor、batch/queue、storage/history、seo/precache 脚本 | Node + happy-dom + fake-indexeddb；engine 用 `FakeEngine`（注入固定 cutout） |
| E2E-fast | Playwright | 全 UI 流（上传→进度→结果→下载→切背景→错误文案→无障碍） | chromium/webkit 双项目；`playwright route` 把引擎动态 import URL 劫持为 stub 模块（返回固定 PNG），秒级、可离线 |
| E2E-real | Playwright（nightly） | 真模型链路：首访进度、缓存复用 0 请求、耗时预算、断网二访 | chromium；真实 CDN/自托管模型 |
| 人工 | BrowserStack + 真机 | PRD §4.4 兼容矩阵、iOS Safari 真机 OOM/触摸目标 | 五端冒烟 |

### 5.2 单测用例（vitest）

- `image.test.js`：magic bytes 嗅探（JPEG/PNG/WebP/PDF/GIF/HEIC 样本字节流）；30MB/8000px 拒绝边界（29.9MB 过、30.1MB 拒）；`resultFilename(3024,4032) === 'bgoff-cutout-3024x4032.png'`。
- `compositor.test.js`：transparent 模式像素原样；white 模式背景像素 `RGB(255,255,255)+A255` 且前景半透明像素正确混合；solid 色板；image 模式 cover（铺满裁切）/contain（留边透明）几何断言。
- `queue.test.js`：FakeEngine 下 20 张串行顺序（`processing` 同时数恒为 1）；第 7 张抛错 → 其余 19 张 done；retry 后该张 done；第 21 张被拒；`zipAll()` 产物用 fflate `unzipSync` 解开断言条目数/文件名/尺寸头。
- `history.test.js`：fake-indexeddb 下写 31 条淘汰最旧；50MB 配额淘汰；隐私模式（mock `indexedDB.open` 抛错）返回 null；clear 清空。
- `precache-manifest.test.js`：sw.js 内清单每个路径在 `site/` 实际存在且 hash 匹配。
- `seo.test.js`：5 页四件套唯一性、JSON-LD 可解析、FAQ JSON-LD 与页面 FAQ 文本一致。

### 5.3 E2E 主用例（Playwright）

`tool-flow.spec.js`（核心，fast 层）：

```ts
test('upload → process → download PNG (full-size, alpha)', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', r => requests.push(`${r.method()} ${r.url()}`));   // 零上传断言的原始记录

  await page.goto('/');
  await page.setInputFiles('#file-input', 'fixtures/product-3024x4032.png');
  await expect(page.getByRole('status')).toContainText('Done — 3024×4032 px, processed on your device.');

  const [download] = Promise.all([page.waitForEvent('download'),
                                  page.getByRole('button', { name: /Download Full-Size PNG/ }).click()]);
  const path = await (await download).path();
  const buf = await fs.readFile(path);
  expect(buf[0]).toBe(0x89); expect(buf[1]).toBe(0x50);                 // PNG magic
  expect(buf.readUInt32BE(16)).toBe(3024);                              // IHDR width
  expect(buf.readUInt32BE(20)).toBe(4032);                              // IHDR height
  expect((await download).suggestedFilename()).toBe('bgoff-cutout-3024x4032.png');
  // IHDR color type = 6 (RGBA) ⇒ alpha 通道完整
  expect(buf[25]).toBe(6);

  // 零上传：无 POST；请求 URL 全部在白名单（M0: self+jsDelivr+staticimgly；M1: self）
  expect(requests.filter(r => r.startsWith('POST'))).toHaveLength(0);
  for (const r of requests) expect(isAllowedOrigin(r)).toBe(true);
});
```

其余 E2E：全窗口拖拽蒙层、粘贴上传、错误文案逐字匹配 §4.4 表、White BG 300ms 内像素翻转且请求日志零增量、多文件取首个 + 批量提示、WASM 缺失（`addInitScript` 删 `WebAssembly`）→ unsupported 态、axe-core 无障碍扫描、Lighthouse 断言。

`offline.spec.js`（real 层，M2）：首访真实抠图成功 → `context.setOffline(true)` → 重开页面全流程成功、Network 0 失败。

### 5.4 P0 AC → 测试用例映射表

PRD P0 共 **21 条 AC**（P0-1×5 + P0-2×6 + P0-3×4 + P0-4×3 + P0-5×3），逐条映射如下：

| AC | 验证要点 | 用例 | 层级 |
|---|---|---|---|
| P0-1 AC1 | 首访模型下载 0–100% 进度 + "first time only (~40 MB)" 文案；未加载完不推理 | E-R1：节流网络下 progressbar `aria-valuenow` 单调递增且文案先于推理出现 | E2E-real（nightly） |
| P0-1 AC2 | 二访 0 模型请求；≤5s 出图（≤2000×2000 基准） | E-R2：第二次加载请求日志无模型 URL；计时断言（CI 放宽 3× 容差，基准人工复核） | E2E-real + 手动 |
| P0-1 AC3 | 全程无图片 POST；断网二访可用 | E-F1（POST=0 + URL 白名单，见 §5.3）；E-R3（setOffline 二访全流程） | E2E-fast + real |
| P0-1 AC4 | 无 WASM → 明确"不支持"提示，非静默失败 | E-F2：删 `WebAssembly` 后断言 unsupported 态文案 | E2E-fast |
| P0-1 AC5 | >8000px / >30MB 立即拒绝并给出原因 | U-1（单测边界）；E-F3：上传 8001px 与 31MB 合成样本断言 §4.4 文案 | 单测 + E2E-fast |
| P0-2 AC1 | 点击打开文件选择器，`accept=image/*` | E-F4：`page.waitForEvent('filechooser')` + accept 属性断言 | E2E-fast |
| P0-2 AC2 | dragover 高亮 + 文案切换；drop 立即处理 | E-F5：DataTransfer 拖放模拟，断言 class/文案 → processing | E2E-fast |
| P0-2 AC3 | 全窗口拖拽蒙层；drop 被捕获；无浏览器默认行为 | E-F6：对 body drop，断言蒙层出现 + 开始处理 + 无导航 | E2E-fast |
| P0-2 AC4 | Ctrl/Cmd+V 粘贴即上传 | E-F7：dispatch paste 事件携带文件 → processing | E2E-fast |
| P0-2 AC5 | 非 JPG/PNG/WebP → 拒绝提示 | U-1 扩展；E-F8：PDF/GIF 样本断言格式文案 | 单测 + E2E-fast |
| P0-2 AC6 | 多文件取第一个 + "批量即将支持"提示 | E-F9：双文件选择断言 | E2E-fast |
| P0-3 AC1 | 输出尺寸精确 = 输入尺寸（canvas 实际像素） | E-F1 扩展：IHDR 3024×4032（§5.3） | E2E-fast |
| P0-3 AC2 | alpha 通道完整、无水印 | E-F1：IHDR color type=6 + 角部像素 alpha=0 且无水印像素 | E2E-fast |
| P0-3 AC3 | 文件名 `bgoff-cutout-{宽}x{高}.png` | U-2（单测）；E-F1：`suggestedFilename()` | 单测 + E2E-fast |
| P0-3 AC4 | 显示实际分辨率 + "processed on your device" | E-F1：状态行文案模式断言 | E2E-fast |
| P0-4 AC1 | 300ms 内切换；无新推理/网络请求 | E-F10：点击 White 后 ≤300ms 像素翻转 + 请求日志零增量 | E2E-fast |
| P0-4 AC2 | 白底纯度 RGB(255,255,255) 无杂边 | E-F11：导出→解码→四角+随机背景采样断言纯白不透明 | E2E-fast |
| P0-4 AC3 | 下一张保持背景模式选择 | E-F12：白底→New image→再抠图→断言仍白底（localStorage 持久化，§3.6） | E2E-fast |
| P0-5 AC1 | 全新无痕上下文全流程无注册/邮箱/付费墙 | E-F13：全新 context 无 storage 全流程成功 | E2E-fast |
| P0-5 AC2 | 无 cookie consent 横幅 | E-F13 断言无横幅 DOM + `document.cookie` 为空 | E2E-fast |
| P0-5 AC3 | 无任何浏览器权限请求 | E-F14：Permissions 全 deny 策略下全流程成功 + CI 静查源码无 Permissions API 调用 | E2E-fast + 静查 |

### 5.5 性能与兼容验证

- 耗时基准：nightly E-R4 真实模型下 20×2000px 队列 ≤100s（P1-1 AC5）、单张 ≤5s。
- Web Vitals：Lighthouse CI 移动端模拟（LCP<2.5s / CLS<0.1 / INP<200ms）；CLS 由结果区 aspect-ratio 预占位结构性保证。
- 兼容矩阵：BrowserStack（Chrome/Edge/Firefox/Safari 桌面各 ≥90/≥90/≥90/≥15）+ 真机 iPhone SE 冒烟；Safari 15 重点回归 import map shim（M0）/ bundle（M1）。

---

## 6. 部署设计（Cloudflare Pages）

### 6.1 上线方式：Git 集成为主，直传为灾备

| 方式 | 流程 | 适用 |
|---|---|---|
| **Git 集成（主）** | GitHub 仓库 → Pages 项目 `build command: 无`、`output: site` → main 推送即生产发布，PR 自动获得 `*.pages.dev` 预览 URL | 日常迭代：预览验收 → merge 上线；发布即快照，随时一键回滚 |
| Direct Upload（灾备/应急） | `npx wrangler pages deploy site --project-name=bgoff` 或 Dashboard 拖拽 | Git 平台故障、紧急热修 |

无构建命令意味着 Pages 只做纯文件分发，部署时间 ≈ 上传时间；免费档 500 builds/月对本项目绰绰有余。生产分支保护：仅允许 CI 全绿的 PR 合入 main。

### 6.2 `_headers`（安全头 + 缓存策略）

`site/_headers`：

```
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), interest-cohort=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Cross-Origin-Opener-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' https://cdn.jsdelivr.net https://staticimgly.com; worker-src 'self' blob:; media-src 'blob:'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'

/assets/js/vendor/*
  Cache-Control: public, max-age=31536000, immutable
/assets/css/*
  Cache-Control: public, max-age=31536000, immutable
/assets/model/*
  Cache-Control: public, max-age=31536000, immutable
/icons/*
  Cache-Control: public, max-age=31536000, immutable
/og.png
  Cache-Control: public, max-age=604800

/*.html
  Cache-Control: max-age=0, must-revalidate
/sw.js
  Cache-Control: no-cache
/manifest.webmanifest
  Cache-Control: no-cache
/sitemap.xml
  Cache-Control: max-age=3600
```

**CSP 两阶段**：

- **M0（上方为准）**：script-src/connect-src 放行 `cdn.jsdelivr.net`（库 JS 与 ort）、`staticimgly.com`（模型数据）；`'wasm-unsafe-eval'` 供 onnxruntime 编译 WASM（现代浏览器均支持，Safari 15 需验证，不支持则临时以 `unsafe-eval` 收窄替代并记录例外）；`style-src 'unsafe-inline'` 因现稿存在内联样式，M1 重构后移除。
- **M1（自托管后收窄，隐私声明的技术兑现）**：

```
Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; media-src 'blob:'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
```

- **分析统计例外**（若启用 self-hosted Umami/Plausible）：仅追加自有子域（如 `https://stats.bgoff.app`）到 `script-src` + `connect-src`，并在 privacy 页"Third-party requests"节声明；不引入任何第三方追踪域。
- HTML 全部逻辑外置（§2.8），CSP 无 `unsafe-inline` script——XSS 面最小化；`connect-src` 无通配符，从协议层禁止任何图片数据出站（与 P0-1 AC3 互为保险）。
- 注意：**不加 COEP**（`require-corp` 会阻断 M0 的 jsDelivr 资源除非其 CORP 头配合；onnxruntime 单线程模式无需 cross-origin isolation）。M2 后若启用多线程 WASM 提速，再连同同域模型一起评估 COOP/COEP。

### 6.3 自定义域 bgoff.app 步骤

1. **域名**：注册 `bgoff.app`（.app 强制 HSTS 是加分项，与隐私定位一致）；DNS 托管到 Cloudflare（添加站点，按注册商指引改 NS）。
2. **Pages 绑定**：Pages 项目 → Custom domains → 添加 `bgoff.app`（zone 在同账号下自动创建 CNAME 记录）；再添加 `www.bgoff.app` 并启用 **Redirect to `bgoff.app`**（301，canonical 统一 apex）。
3. **证书**：Cloudflare Universal SSL 自动签发 apex + www；开启 Always Use HTTPS。
4. **同步改造**：全站 canonical/OG url/JSON-LD url/sitemap 统一 `https://bgoff.app/...`；`_headers` HSTS 生效。
5. **验证**：`curl -sI https://bgoff.app` 核对 200/安全头/CSP；securityheaders.com 评级 A 以上；SSL Labs ≥A。
6. **收录**：GSC 建 `https://bgoff.app` 资源（Domain property）→ 提交 sitemap → 24h 内完成（PRD M1）。

### 6.4 发布与回滚流程

```
内容/样式改动 → PR → 预览 URL 验收（含 Lighthouse CI）→ merge main → 生产发布（秒级）
模型/引擎升级（低频）→ 跑 tools/vendor-engine.mjs → 全量 E2E（real 层）→ 目录版本号 v{N+1}
                   → SW 缓存组换名自动淘汰旧版 → 发布
回滚            → Pages Deployments 列表一键 Rollback（静态快照，秒级生效）
```

---

## 7. 风险表

| # | 风险 | 等级 | 影响 | 对策 | 触发信号/监控 |
|---|---|---|---|---|---|
| R1 | **CDN 单点依赖**：M0 库 JS（jsDelivr）+ 模型数据（staticimgly）任一故障 = 核心功能瘫痪 | 高（仅 M0/M1 前窗口） | 上传后卡加载，转化清零 | ①M1 自托管（ADR-4，消灭该风险）；②SW/HTTP 缓存兜底已抠过图的二访用户；③加载失败 [Retry] 路径兜底；④外部 uptime 监控（模型 URL 探活） | uptime 探针连续 2 次失败 → 立即触发 M1 自托管提前执行 |
| R2 | **@imgly 版本漂移**：动态 import URL 若浮动到新版本，可能引入行为/许可变化甚至 404 | 高 | 全站不可用或静默行为变化 | ①URL 精确锁定 `@1.7.0` + ort `@1.21.0`（import map 与文档双写死）；②CI 静查源码中无未锁版本的 CDN URL；③升级流程：改版本 → real 层 E2E 全绿 → M1 后 vendor bundle 内容 hash 锁定，风险归零 | CI 版本锁定检查失败即 fail |
| R3 | **商标风险**："remove.bg" 为第三方商标，alternative 页依赖该词承接流量 | 中 | 投诉/下架/域名争议 | ①品牌/域名不含 removebg；②仅作**事实性对比 + 指示性合理使用**（nominative fair use）：不模仿其 VI/配色、不暗示关联或背书、对比页显著标注 "not affiliated with remove.bg or Canva"；③价格/事实全部带日期戳与出处；④预留响应预案：收到投诉 48h 内评估，可 301 alternative 页至中性标题版本而不动工具页 | 法务信箱/主机商投诉通知 |
| R4 | **模型许可**：@imgly 包 license（GPL 家族声明）与底层 IS-Net 权重（DIS5K 数据集研究用途声明）的商用边界存疑 | 高（若误用） | 下架/法律纠纷 | ①M1 前完成法务确认（PRD 风险表承诺），确认前保持现状不改许可相关宣传；②`core/engine` 抽象保证 48h 内可切换备选引擎：rembg U²-Net ONNX 自托管（Apache-2.0 代码，权重许可需同查）或 MediaPipe 分割（Apache-2.0，质量降档）；③对比页对质量差异的诚实表述不变，切引擎不影响承诺 | 法务确认结论（硬性里程碑门禁） |
| R5 | **iOS Safari 内存/性能**：低端 iPhone 大图推理 OOM 或超时 | 中 | 移动端 ~40% 流量体验受损 | §3.2 全套内存策略；真机 iPhone SE 基准测试；OOM 走 §4.4 文案不白屏 | 真机冒烟失败 / 错误文案聚合超阈值 |
| R6 | **SEO 窗口错过**：内容站 7 天内固化 alternative 排名 | 中 | 核心流量策略落空 | M1 七天收录节奏（sitemap+GSC）；对比页实测数据差异化；工具词不硬碰（PRD 既定策略） | GSC 收录/点击日报 |
| R7 | **质量落差**：IS-Net 本地模型不及 remove.bg 云端专有模型（发丝级场景） | 中 | 口碑反噬 | 对比页诚实标注 trade-off；定位锚定"隐私+全尺寸免费"；失败场景（复杂发丝）不承诺 | 用户反馈/转化漏斗上传→下载 ≥70% |
| R8 | **localStorage/IndexedDB 不可用**（隐私模式、企业策略禁存储） | 低 | 偏好/历史失效 | 全部为增强功能：偏好读失败用默认值，历史静默禁用 + 一行说明（P1-3 AC3）；核心流程零依赖 | E2E-F14（全 deny 上下文） |
| R9 | **SW 更新事故**（缓存住旧 HTML 或新 SW 未激活） | 低 | 用户看到旧版本/功能错乱 | sw.js no-cache；HTML network-first；版本化缓存组 activate 时全量清理；CI precache 清单一致性测试 | nightly offline/更新用例 |
| R10 | **单人维护总线因子** | 低 | 迭代中断 | 本设计文档 + ADR + AC 映射表保证可交接性；所有复杂度集中在 core/engine 一个模块 | — |

---

## 附录 A：文档章节清单

1. 设计原则
2. 总体架构（架构总览 / 资产与模型加载链路 / 为什么不需要后端 / ADR 摘要）
3. 模块划分（依赖关系 / core.engine / core.image / ui / bg.compositor / batch / storage.history / pages）
4. 关键技术方案（模型缓存与降级 / 内存策略 / 批量队列与 ZIP / PWA / SEO / 本地存储清单）
5. 目录结构与构建方案（选型对比 / repo 树 / 质量门禁）
6. 测试方案（分层 / 单测 / E2E / P0 AC 映射 21 条 / 性能与兼容）
7. 部署设计（上线方式 / _headers 与 CSP / 自定义域步骤 / 发布回滚）
8. 风险表（R1–R10）
