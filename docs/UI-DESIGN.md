# BGOff 视觉设计规范（UI-DESIGN）

| 项 | 内容 |
|---|---|
| 适用范围 | bgoff.app 全站 5 页：index（工具）、remove-bg-alternative（对比）、privacy、batch、about |
| 设计基调 | GitHub Primer Dark 延续——克制的暗色开发者美学，绿色 accent 只用于「可执行动作」 |
| 关联文档 | `docs/PRD.md`（功能与 AC）、`site/index.html`（现稿基线） |

---

## 1. 设计系统（Design Tokens）

### 1.1 色板（延续现有暗色系，全部对比度已实测）

**基础色**

| Token | 值 | 用途 | 对比度（实测） |
|---|---|---|---|
| `--bg-base` | `#0d1117` | 页面底色 | — |
| `--bg-surface` | `#161b22` | 卡片 / dropzone / 表头 / 次级按钮 | — |
| `--bg-overlay` | `#1c2431` | dropzone hover/dragover、全页拖拽蒙层 | — |
| `--border-default` | `#30363d` | 卡片描边、分隔线、虚线框 | — |
| `--border-muted` | `#21262d` | 次级分隔（表格外框、footer 上边线） | — |
| `--fg-default` | `#e6edf3` | 标题、正文主色 | 16.0:1（对 base）/ 14.6:1（对 card） |
| `--fg-muted` | `#8b949e` | 说明文字、meta、footer | 6.2:1（对 base）/ 5.6:1（对 card） |
| `--fg-body-alt` | `#c9d1d9` | 长文页（对比页/隐私页）正文 | 11.2:1（对 card） |

**语义色（仅用于状态，不做装饰）**

| Token | 值 | 用途 | 对比度（对 `#0d1117`） |
|---|---|---|---|
| `--accent` | `#3fb950` | 主按钮、logo、徽章、成功态、链接 | 7.45:1 |
| `--accent-hover` | `#4cc36b` | 主按钮 hover（亮度 +5%） | ≥7:1 |
| `--accent-active` | `#2ea043` | 主按钮 active（按压变深） | — |
| `--accent-fg` | `#0d1117` | 主按钮上的文字 | 7.45:1 |
| `--warning` | `#d29922` | 大图耗时预告、配额提示 | 7.50:1 |
| `--danger` | `#f85149` | 失败态文字/边框 | 5.65:1 |
| `--info` | `#58a6ff` | 焦点环、信息性链接 | 7.49:1 |

**规则**：绿色 `#3fb950` 是"行动色"——只出现在按钮、可点击链接、成功结果、徽章上；禁止用于纯装饰性背景块。全站唯一亮色，制造强识别。

**透明预览棋盘（canvas 背景）**：`#21262d` / `#2d333b`，8×8px 方格，2 格一循环（CSS `conic-gradient` 实现，背景跟随容器圆角）。

### 1.2 字体
- **不引入任何外部字体**（隐私承诺：零第三方请求）。系统栈：
  `-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`
- 后续 A/B 可选自托管 Inter（woff2 ≤40KB，随 SW 缓存），上线前不得引入 Google Fonts CDN。
- 字号阶梯（px / 行高）：

| Token | 值 | 用途 |
|---|---|---|
| `h1` | 34/1.2（移动端 26/1.25） | 页面主标题（每页唯一） |
| `h2` | 24/1.3 | 区块标题 |
| `h3` | 18/1.35（卡片内 16） | 卡片标题、对比页小节 |
| `body` | 16/1.6–1.7 | 正文 |
| `lead` | 17/1.5 | H1 下副标题 |
| `small` | 14/1.5 | 按钮、导航、说明 |
| `meta` | 13/1.5 | footer、日期、表格说明 |
| `mono` | 14 | 代码/存储键名（隐私页），`ui-monospace, SFMono-Regular, Menlo` |

- 字重：标题 700–800（logo 800），正文 400，按钮 700。
- 全站正文左对齐，仅结果区与 footer 居中。

### 1.3 间距（4px 基数）
`--s1:4 · --s2:8 · --s3:12 · --s4:16 · --s6:24 · --s8:32 · --s12:48 · --s16:64`
- 区块间垂直节奏：`--s12`（48px），大区块之间 `--s16`。
- 卡片内边距：20px；页容器水平内边距：24px（移动端 16px）。
- 容器宽度：工具页 `880px`，内容页 `820px`，文本页（privacy/about）`720px`，均 `margin: 0 auto`。

### 1.4 圆角
| Token | 值 | 用途 |
|---|---|---|
| `--r-sm` | 4px | 输入框、代码块、表格单元格内元素 |
| `--r-md` | 10px | 按钮 |
| `--r-lg` | 12px | 卡片、canvas 容器 |
| `--r-xl` | 16px | dropzone |
| `--r-pill` | 99px | 徽章 |

### 1.5 阴影（暗色 UI 阴影克制，靠边框分层）
- `--shadow-card: 0 1px 0 rgba(255,255,255,.04) inset`（顶部高光，卡片质感）
- `--shadow-float: 0 8px 24px rgba(1,4,9,.6)`（仅弹层/批量页 sticky 操作条）
- 层级优先用 1px `--border-default` 描边表达，阴影只给浮起元素。

### 1.6 动效
- 全局过渡：`150ms ease-out`；dragover 蒙层 `200ms`；进度条宽度 `300ms linear`。
- `prefers-reduced-motion: reduce` 时全部过渡与进度条动画置为瞬时（进度仍需更新数值文本）。

---

## 2. 通用组件

### 2.1 Header（全站一致）
- 高 64px，sticky，底部 1px `--border-default`；左 logo（20px/800/绿色，链回 `/`），右导航 14px `--fg-muted`，hover 变 `--fg-default`。
- 导航项固定 5 个以内：`remove.bg Alternative · Free Tool · Batch · Privacy · About`。
- **移动端不做汉堡菜单**（页数少）：导航允许横向滚动（`overflow-x:auto; scrollbar-width:none`），当前页项 `--fg-default` 加下划线 2px accent。
- Header 必须含 `role="banner"`，nav 用 `<nav aria-label="Main">`。

### 2.2 Footer（全站一致）
- 顶部 1px `--border-muted`，24px 内边距，13px `--fg-muted` 居中一行：`© 2026 BGOff · <links> · Your photos stay on your device.`
- 每页 footer 链接集按页面相关性不同（index 页带 alternative 链接做内链权重传递）。

### 2.3 按钮
| 类型 | 样式 |
|---|---|
| Primary | bg `--accent`，fg `#0d1117`，700，radius 10，padding 12×28，hover `--accent-hover`，active `--accent-active` |
| Secondary | bg `--bg-surface`，fg `--fg-default`，1px `--border-default`，hover bg `--bg-overlay` |
| Ghost | 无底无边，fg `--fg-muted`，hover fg `--fg-default`（用于"New image"等低权重操作） |

- 每屏只允许一个 Primary。按钮最小点击区 44×44px（移动端）。

### 2.4 徽章（Badge）
- 胶囊：bg `--bg-surface`，1px `--border-default`，13px `--accent` 文字，padding 6×14。
- index 页固定 5 枚：`✓ 100% Free · ✓ No Signup · ✓ No Watermark · ✓ Full-Size Download · ✓ Photos Never Uploaded`。

### 2.5 上传区（Dropzone）——全站视觉焦点
状态机：`default → hover → dragover → processing → result / error → unsupported`
- **default**：`--bg-surface` 底，2px dashed `--border-default`，radius 16，桌面 padding 56×24（高 ≥220px），主行 18px `--fg-default`，副行 14px `--fg-muted`。
- **hover**：边框转 `--accent`，bg 转 `--bg-overlay`。
- **dragover**：同 hover + 主文案切换为"Drop to remove the background"；全窗口拖拽时另加 fixed 全页蒙层（rgba(13,17,23,.8) + 居中提示，见 §4.2）。
- **processing**：dropzone 保持可见但置灰（`opacity:.5; pointer-events:none`），下方出现进度条与状态文案。
- **result**：结果区出现（见 2.7），dropzone 隐藏。
- **error / unsupported**：边框转 2px dashed `--danger`，错误文案见 §4.4。
- 尺寸（移动端）：padding 32×16（高 ≥160px），主行 16px。
- 无障碍：`role="button"`、`tabindex="0"`、`aria-label="Upload an image to remove its background"`，Enter/Space 触发文件选择。

### 2.6 进度条 + 状态文案
- 条：高 6px，bg `--border-default`，radius 3，填充 `--accent`；两阶段文案区分（模型下载 / 推理中）。
- 容器 `role="progressbar"`，`aria-valuemin/max/now` 全量输出；状态区 `aria-live="polite"`。
- 条上方始终有一行 14px `--fg-muted` 纯文本描述当前阶段（屏幕阅读器与慢速网络用户双保险）。

### 2.7 结果区
- canvas 容器：inline-block，max-width 100%，radius 12，棋盘底（见 1.1）；容器提前占位（min-height 由图片比例预计算），保证 CLS=0。
- 操作行：Primary「Download Full-Size PNG」+ Secondary「White BG / Transparent（二选一高亮）」+ Ghost「New image」；移动端两列 grid。
- 成功文案显示在操作行上方 14px。

### 2.8 对比表格（alternative 页 / 批量页规格表）
- 14px；表头 bg `--bg-surface` fg `--fg-default`；单元格 1px `--border-default`，fg `--fg-muted`，BGOff 行整行加 `outline:1px solid var(--accent)` 区分。
- 移动端：外层 `overflow-x:auto` 容器 + 首列 `position:sticky; left:0; background:var(--bg-surface)`；容器必须 `tabindex="0"` + `aria-label`（键盘可滚动）。

---

## 3. 页面布局规范

### 3.1 index.html（工具页，转化主场）
**首屏（≤900px 视口高度内必须完整可见）**，自上而下：
1. H1（34px）：`Remove Image Background — Free, Instant, Never Uploaded`
2. lead 副标题 1 行 + 5 枚徽章（单行 flex-wrap）
3. **Dropzone（视觉重心，占首屏 ≥30% 高度）**——dropzone 本身就是主 CTA，不需要额外按钮。
4. 进度条/状态区预留高度（`min-height:52px`，含进度条高度，防 CLS）。

**信息层级（首屏之下）**：`Why BGOff?`（3 卡：Private by design / Truly free / remove.bg successor）→ `How it works`（3 步卡）→ footer。
- 结果出现后：结果区替换 dropzone 位置，**下载按钮必须在首屏内**，操作行上方留成功文案。
- CTA 位置汇总：dropzone（主）；结果区 Download PNG（转化闭环）；`Why` 区第 3 卡文字内链 alternative 页（内链）。
- 移动端要点：徽章换行为 2 行可接受但 ≤2 行；dropzone 副行文案可截断为"Processed on your device"；结果操作按钮改 2×2 grid；header 导航横滚。
- 附加区（P1 前上线）：FAQ 区块（4 问，映射 FAQPage schema：隐私/尺寸/是否真免费/浏览器要求），放在 How it works 之后。

### 3.2 remove-bg-alternative.html（对比页，SEO 承接页）
**首屏要求**：H1（30px）+ 更新日期行（13px muted：`Updated December 2026 · …`）+ **TL;DR 框**（`--bg-surface` + 1px accent 描边，≤4 bullet 给出"直接答案"，第一个 bullet 即 BGOff 内链 CTA）。用户 3 秒内要知道"答案是什么"。
**信息层级**：TL;DR → 对比总表（7 行 ×4 列，BGOff 行 accent 描边）→ 逐工具小节（h3 + 60–100 字，BGOff 小节带 CTA 框：`--bg-surface` + accent 描边 + `👉 Try the free background remover`）→ 定价参考（remove.bg 遗留价）→ FAQ（映射 FAQPage schema）→ footer。
**CTA 位置**：TL;DR 首 bullet、BGOff 小节 CTA 框、FAQ 答案内链——共 3 处，其余工具小节不放 CTA（保持测评公信力）。
**移动端**：表格横滚 + 首列 sticky（见 2.8）；小节间距 36px；TL;DR 框必须在表格之前（小屏不滚动能读到结论）。
**内容规则**：所有事实（价格、预览尺寸限制）必须有日期戳，文案不得使用无出处的最高级（"best"仅出现在标题与 BGOff 自述，正文用实测陈述）。

### 3.3 privacy.html（信任页）
- 容器 720px；首屏置一个「要点框」：3 个 bullet（✓ Images never leave your device / ✓ No cookies, no trackers / ✓ No accounts, no emails），`--bg-surface` + accent 描边。
- 正文结构：What we collect (almost nothing) → Local storage（**表格列出每个 localStorage/IndexedDB/Cache Storage 键名、用途、清除方法，mono 字体展示键名**）→ Third-party requests（列模型 CDN 及 M1 自托管计划）→ Your rights → Contact。
- 唯一 CTA：返回工具的 Primary 按钮「Try the background remover」置页尾。
- 移动端：无特殊处理（单列文本页）；表格同 2.8 横滚规则。

### 3.4 batch.html（批量页，P1）
**首屏**：H1（`Bulk Background Remover — Free, Private, No Signup`）+ 一行副题 + **多文件 dropzone**（同 2.5，副行改为 `Up to 20 images per run — JPG, PNG, WebP`）。
**队列列表（本页独有组件）**：卡片列表，每行 = 48px 缩略图（圆角 8）+ 文件名（截断省略）+ 尺寸 + 状态徽章（Pending 灰 / Processing 绿+进度 / Done 绿 / Failed 红 + Retry 按钮 + × 移除）。行高 ≥64px，移动端缩略图 40px。
**操作条**：队列下方 **sticky 底部操作条**（bg `--bg-surface`，上 1px 边框，`--shadow-float`）：左侧汇总文案（`12 of 20 done`）+ 总进度条，右侧 Secondary「Download all」+ Primary「Download ZIP」。移动端操作条按钮收窄为图标+短文案。
**失败态**：Failed 行默认折叠错误详情，点击行展开原因；页尾固定一行说明"Processing happens on your device — large batches may take a while."
**空态**：无任务时队列区域显示 `No images yet — drop up to 20 to start.`

### 3.5 about.html（信任 + 转化辅助）
- 容器 720px。结构：使命 1 段（为什么做 BGOff：remove.bg 关停 + 隐私立场）→ 时间线（3 节点：2026-12-01 remove.bg 关停 / 2026-12 上线 / 后续路线：批量→API）→ 「How BGOff makes money」诚实段（免费工具 + 付费 API，本地工具永不收费）→ 联系邮箱（`mailto:`，mono 展示）。
- 页尾 Primary CTA「Remove a background now」。
- 无 tracking 声明复用 privacy 要点框样式。

---

## 4. 交互细节（文案全部英文，面向美国用户）

### 4.1 上传区状态文案
| 状态 | 主行 | 副行 |
|---|---|---|
| default | 🖼️ Drop an image here, or click to browse | JPG, PNG, or WebP — up to 30 MB. Processed on your device, never uploaded. |
| dragover | Drop to remove the background | （副行隐藏） |
| 全页蒙层 | Drop anywhere to start | — |

### 4.2 进度两阶段文案（状态行 `aria-live="polite"`）
| 阶段 | 文案 |
|---|---|
| 模型下载（仅首访） | `Loading the AI model — first time only (~40 MB). Hang tight…`（进度条走 0→100%，完成后自动切下一阶段） |
| 推理中（≤2000px） | `Removing background…` |
| 推理中（>2000px，预告） | `Removing background — larger image, this can take up to 30 seconds.` |
| 完成 | `Done — 3024×4032 px, processed on your device.`（数字用实际输出替换） |

### 4.3 结果区按钮
`⬇ Download Full-Size PNG`（Primary）· `White BG` / `Transparent`（Secondary，当前态高亮 accent 边框）· `New image`（Ghost）。
「New image」行为：清空结果与 file input，回到 dropzone default 态。

### 4.4 失败态文案（规范：说清原因 + 给下一步动作，禁止 "Oops / Something went wrong"）
| 触发 | 文案 | 附加动作 |
|---|---|---|
| 文件过大 | `That file is 48 MB — please use an image under 30 MB.`（数字动态替换） | 无 |
| 格式不支持 | `We can read JPG, PNG and WebP only. Convert the file and try again.` | 无 |
| 像素过大 | `This image is too large for your browser to handle. Try a version under 4000 px wide.` | 无 |
| 模型下载失败 | `We couldn't download the AI model. Check your connection and try again.` | **[Retry]** Secondary 按钮，点击重试下载，进度条重置 |
| 推理失败/内存不足 | `Your device ran out of memory on this image. Try a smaller version.` | `[Try another image]` |
| 浏览器不支持 WASM | `Your browser doesn't support WebAssembly. Update to the latest Chrome, Edge, Firefox, or Safari.` | 无（永久态） |
| 断网且无缓存 | `You're offline and the AI model isn't cached yet. Reconnect once, and it will work offline forever after.` | `[Retry]` |

- 错误容器：`role="alert"`，fg `--danger`，dropzone 边框转 `--danger`（见 2.5 error 态）。
- 批量页单张失败：行内红色徽章 `Failed` + 展开显示上表对应文案 + 行级 `Retry`。

### 4.5 成功态附加反馈
- 下载点击后按钮文案瞬时变 `✓ Saved`（800ms 后还原），不做 confetti 类庆祝动效（与开发者审美一致）。
- 白底切换时 canvas 直接重绘（300ms 过渡仅作用于透明度淡入，不闪白）。

---

## 5. 可访问性（WCAG 2.1 AA，逐条可验收）

### 5.1 对比度（全部已实测达标，见 §1.1 表）
- 正文/标题/按钮文字 ≥ 4.5:1：✔（最低组合 muted 灰对卡片 5.6:1）。
- 禁止新增任何低于 4.5:1 的前景/背景组合；新色必须先跑对比度脚本再进 token。

### 5.2 焦点态
- 所有可交互元素（按钮、dropzone、导航、表格滚动容器、历史缩略图）：
  `:focus-visible { outline: 2px solid var(--info); outline-offset: 2px; border-radius: inherit }`
- `--info` 蓝色焦点环与绿色 accent 形成色相区分，不依赖颜色唯一识别。
- Tab 顺序 = 视觉顺序；结果区出现时焦点移至 Download 按钮；错误出现时焦点移至错误容器（`tabindex="-1"` + focus()）。

### 5.3 ARIA 标注清单（逐项验收）
| 元素 | 要求 |
|---|---|
| dropzone | `role="button"` + `tabindex="0"` + `aria-label="Upload an image to remove its background"`；Enter/Space 可触发 |
| 状态行 | `aria-live="polite"`（进度、完成、阶段文案播报） |
| 错误信息 | `role="alert"` |
| 进度条 | `role="progressbar"` + `aria-valuemin/max/now` |
| 背景切换按钮组 | `role="group" aria-label="Background"`，当前项 `aria-pressed="true"` |
| 结果 canvas | 容器 `role="img"` + `aria-label="Result preview: subject on transparent background"` |
| 表格 | 标准 `<table>/<th scope="col">`；横滚容器 `tabindex="0"` + `aria-label="Comparison table, scrollable"` |
| 徽章 | 纯装饰 ✓ 不读出（`aria-hidden="true"` 包裹符号，文字保留） |
| 页面结构 | 每页唯一 `h1`；`header role="banner"`、`main`、`footer role="contentinfo"`；跳转链接 "Skip to tool" 置于 body 首元素 |

### 5.4 其他
- `prefers-reduced-motion`：全局过渡/进度动画禁用（见 1.6）。
- 触控目标 ≥44×44px（移动端按钮、队列行 Retry、× 移除）。
- 不用颜色单独承载信息：失败态 = 红 + 文案 + 图标三重编码。
- 键盘全流程验收：不碰鼠标完成 上传（Ctrl+V 或 Tab+Enter）→ 下载（Tab 到按钮+Enter）→ 切背景 → 新图。

---

## 6. 响应式断点与资源

### 6.1 断点
| 断点 | 适用 |
|---|---|
| `<768px` | 单列；dropzone 160px 高；结果按钮 2 列 grid；表格横滚；h1 26px |
| `768–1023px` | 单列保持；间距放大一档 |
| `≥1024px` | 桌面标准；工具页容器 880px |

### 6.2 静态资源规格
- favicon：SVG（绿底 `#3fb950` 圆角方块 + 深色剪刀/抠图符号），16/32/180（apple-touch-icon，180×180 PNG）。
- OG 图：`/og.png` 1200×630，深底 + 左侧产品截图（抠图前后对比）+ 右侧五枚徽章文案，文件 ≤300KB。
- 图片全部显式 `width/height` 或 CSS 占位，杜绝 CLS。

---

## 7. 验收清单（开发自测用）

- [ ] 全站 token 与 §1 一致，无硬编码色值（除棋盘两灰）
- [ ] 五页均含 title/description/canonical/OG（PRD §4.2）
- [ ] dropzone 五态（default/hover/dragover/error/unsupported）截图走查
- [ ] 断网二访全流程可用（PWA SW 后）
- [ ] Lighthouse：Performance ≥90、Accessibility ≥95（移动端）
- [ ] 键盘全流程（§5.4）通过
- [ ] 全部失败文案与 §4.4 表逐字一致（数字动态）
