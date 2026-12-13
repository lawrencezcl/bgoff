# BGOff 产品需求文档（PRD）

| 项 | 内容 |
|---|---|
| 产品名 | BGOff（bgoff.app） |
| 版本 | v1.0（2026-12-13） |
| 状态 | 待评审 → 开发 |
| 文档范围 | P0（已随 MVP 上线草稿）+ P1/P2 规划；非功能需求；成功指标 |
| 关联文档 | `keywords/keyword-plan.md`（选词）、`docs/UI-DESIGN.md`（视觉规范）、`site/index.html`、`site/remove-bg-alternative.html`（现有实现） |

---

## 1. 背景与机会

### 1.1 市场事件：remove.bg 关停
- remove.bg 独立站于 **2026-12-01 9:00 CET 正式关停**，域名 301 跳转至 Canva 背景移除器，原账号体系失效。
- 关停前定价参考：Personal $9/月（40 个全尺寸 credits，年付 $8.10）、按量 $3/3 credits。老用户的两个核心痛点：**免费 612×408 预览太糊**、**不想为 Canva Pro 付费/注册**。

### 1.2 需求侧：搜索流量激增
- 核心词 **"Background Removal" 月搜 122 万，同比 +687%**，且关停后仍在上升（数据源：选词计划 2026-12-13）。
- **"remove.bg alternative / best remove.bg alternative 2027 / remove.bg vs canva" 等词处于内容真空期**。

### 1.3 竞争格局（SERP 实测，2026-12-13，两轮实搜）
- "remove.bg alternative" 前排 **全部是对比内容站**（dreambench.ai、tool-proof.com、dodolaunch.com、designkit.com、mindwiredai.com，均已 12/3–12/5 出文）。**真空位：尚无纯独立工具站的 alternative 落地页**。
- 工具词 "remove background free no signup" 前排已被 Pixelcut、Krea、remove-bg.io、invertimage.com 占据，**不硬碰工具大词，借 alternative 词入场**。
- 差异化情报：
  - iLoveIMG 是唯一全尺寸免费的大厂工具（ToolProof 实测 20 图 17 张干净）。
  - 浏览器本地推理（rembg/MediaPipe/@imgly）= 零 API 成本 + "never uploads" 隐私卖点。
  - 历史转化案例：免注册直出转化 17% vs 注册墙 4%（Soundboost 案例）。
- **窗口期约 1 周**（内容站已铺开），必须在 7 天内让 alternative 页被收录。

### 1.4 定位（一句话）
> remove.bg 的免费继承者：**免注册、无水印、全尺寸透明 PNG、图片永不离开你的设备**（100% 浏览器本地推理）。alternative 对比页用诚实实测数据承接关停流量，工具页承接转化，批量/API 承接付费。

---

## 2. 用户画像与核心场景

| 画像 | 占比预估 | 核心诉求 | 痛点（remove.bg 遗留） | 对应功能 |
|---|---|---|---|---|
| **P1 用户：前 remove.bg 用户**（回流找替代） | ~45% | 一键出图、和以前一样快、不想再注册 | 域名跳转 Canva 后要注册/订阅 | P0 全部；alternative 页答疑 |
| **P2 用户：电商卖家**（Amazon/Shopify/Etsy） | ~25% | 白底图（Amazon 要求纯白 RGB 255）、批量处理 SKU 图 | 免费预览带水印/降分辨率，批量要订阅 | P0-4 白底；P1-1 批量；P1-2 背景替换 |
| **P3 用户：设计师/自由职业者** | ~15% | 透明 PNG 全尺寸、质量可信、客户素材保密 | 云端上传客户素材有合规顾虑 | P0-1 本地推理（隐私卖点）；P2-1 API |
| **P4 用户：普通一次性用户**（证件照、表情包、家庭照片） | ~15% | 免费、无水印、不泄露私人照片 | 到处都是注册墙和 credit 限制 | P0 全部；P1-3 历史（本地） |

**核心用户旅程（P0 主路径）**：
GSC/对比页进入 index → 拖图 → （首访）模型加载 40MB 进度提示 → <5s 出图 → 预览（透明棋盘底）→ 下载全尺寸 PNG（或切白底再下）。全程 0 注册、0 上传、0 水印。

---

## 3. 功能需求拆解（P0 / P1 / P2）

### 优先级总览

| 级别 | 功能 | 里程碑 |
|---|---|---|
| P0 | 本地浏览器抠图、拖拽/点击上传、全尺寸透明 PNG 下载、白底切换、免注册 | M0（已上线草稿） |
| P1 | 批量处理、背景替换、历史记录（IndexedDB）、PWA | M2（D+14） |
| P2 | API、账号订阅、多语言 | M3（D+30+） |

---

### P0-1 本地浏览器抠图（核心引擎）

**描述**：使用 `@imgly/background-removal`（WASM，onnxruntime-web）在浏览器内完成主体分割，全程零上传。首访从 CDN 加载模型资源（约 40MB）并缓存；二次使用完全离线可用。

**用户故事**：作为注重隐私的用户，我希望 AI 在我自己的设备上运行，这样我的照片永远不会被上传到任何服务器——即使 BGOff 想看也看不到。

**验收标准（AC）**：
- **AC1（首访加载）**：Given 用户首次访问并提交图片，When 推理开始前，Then 页面通过 `progress` 回调展示模型下载总进度（0–100%）与文案"first time only (~40 MB)"，且模型未加载完成前不开始推理。
- **AC2（缓存复用）**：Given 模型已缓存，When 用户第二次处理图片，Then DevTools Network 面板中无任何模型相关新请求，且从点击到出图 ≤5s（输入 ≤2000×2000px，2020 级主流笔记本基准）。
- **AC3（零上传验证）**：Given 任意一次处理，When 抓取全程网络请求，Then 除模型/库静态资源（GET）外无任何图片 POST 请求；断网状态下二次使用全流程仍可完成。
- **AC4（降级提示）**：Given 浏览器不支持 WebAssembly（feature-detect `WebAssembly.instantiate`），When 用户打开页面，Then 上传区显示明确的"浏览器不支持"提示并提供升级建议，而非静默失败。
- **AC5（内存保护）**：Given 输入图长边 >8000px 或文件 >30MB，When 提交，Then 立即拒绝并提示原因与建议（见文案规范），不进入推理流程。

**技术备注**：M1 起将模型资源自托管到 bgoff.app 同域（消除 jsdelivr 单点依赖 + 让"零第三方请求"隐私声明完全成立）；上线前需确认 @imgly 包及底层模型（IS-Net）的商用许可。

---

### P0-2 拖拽 / 点击上传

**描述**：上传区（dropzone）支持点击选择文件、拖拽投放、剪贴板粘贴（Ctrl/Cmd+V）；拖拽进入浏览器窗口任意位置时显示全页高亮蒙层，防止图片被误丢到浏览器直接打开。

**用户故事**：作为从 remove.bg 迁移来的用户，我希望用最熟悉的方式（拖图进来）一步开始，不需要任何学习成本。

**AC**：
- **AC1（点击）**：Given 用户点击 dropzone，Then 打开系统文件选择器，且 `accept` 限定 `image/*`。
- **AC2（拖拽）**：Given 用户拖文件悬停于 dropzone，When dragover 触发，Then dropzone 进入高亮态（边框变 accent 绿、文案切换，见 UI 规范）；drop 后立即开始处理第一个文件。
- **AC3（全窗口捕获）**：Given 用户将文件拖到页面任意位置（非 dropzone），When dragover 触发，Then 显示全页半透明蒙层"Drop anywhere to start"，drop 同样被捕获处理；若未处理则浏览器默认行为（直接打开图片）不得发生（`preventDefault` 覆盖 window 级 dragover/drop）。
- **AC4（粘贴）**：Given 用户已在系统剪贴板中复制了一张图片，When 在页面按 Ctrl/Cmd+V，Then 等同于上传该图片并开始处理。
- **AC5（格式校验）**：Given 拖入/选择的文件不是 jpg/png/webp（如 PDF、GIF 动图首帧之外的格式、HEIC），Then 显示不支持的类型提示，不进入推理。
- **AC6（多文件）**：Given P0 仅支持单张，When 用户一次选择多个文件，Then 取第一个处理，并提示"批量处理即将支持"。

---

### P0-3 全尺寸透明 PNG 下载

**描述**：输出透明 PNG 分辨率 = 输入原始分辨率，无水印，无任何降质。

**用户故事**：作为电商卖家，我需要和原图完全同尺寸的透明 PNG，直接用于 Amazon/Shopify 上架，不再忍受 612×408 的预览图。

**AC**：
- **AC1（尺寸一致）**：Given 输入 3024×4032，When 处理完成，Then 输出 PNG 尺寸精确等于 3024×4032（canvas 实际像素验证，非 CSS 显示尺寸）。
- **AC2（通道完整）**：Given 处理完成，When 导出，Then PNG 保留完整 alpha 通道（棋盘预览可见透明区域），文件无水印。
- **AC3（文件命名）**：Given 点击下载，Then 保存文件名为 `bgoff-cutout-{宽}x{高}.png`。
- **AC4（完成反馈）**：Given 处理完成，Then 状态区显示实际分辨率与"processed on your device"确认文案。

---

### P0-4 白底切换

**描述**：结果区提供 Transparent / White 背景切换；白底模式合成纯白 RGB(255,255,255) 背景，满足 Amazon 白底图要求。切换仅做 canvas 重绘，**不重新推理**。

**用户故事**：作为电商卖家，我希望一键把抠好的图铺白底导出，不用再打开 Photoshop 合成。

**AC**：
- **AC1（切换速度）**：Given 已有抠图结果，When 点击 White BG / Transparent，Then 预览在 300ms 内完成切换，且不发起新的推理（无模型计算、无网络请求）。
- **AC2（白底纯度）**：Given 切到 White BG 并下载，Then 导出图背景像素为纯白 RGB(255,255,255)，无棋盘纹理残留、无半透明杂边。
- **AC3（状态保持）**：Given 用户处理下一张图，Then 背景模式保持上次选择。

---

### P0-5 免注册（贯穿性原则）

**用户故事**：作为讨厌注册墙的用户，我希望打开网站就能用完整个流程，不留下任何个人信息。

**AC**：
- **AC1（无阻断）**：Given 未登录的全新访客（无痕窗口），When 完成上传→抠图→下载全流程，Then 全程不出现注册/登录/邮箱/付费墙弹窗，不要求任何输入。
- **AC2（无 Cookie 弹窗）**：Given 首访，Then 页面不展示 cookie consent 横幅（因站点不设置追踪 Cookie，见隐私 NFR）。
- **AC3（无依赖门槛）**：Given 关闭 JavaScript 之外的一切权限请求（定位/通知等），Then 全流程不受影响（站点不得请求任何浏览器权限）。

---

### P1-1 批量处理（/batch.html）

**描述**：单页批量工具：一次投放最多 20 张图，前端队列串行推理（避免内存溢出），每张独立状态与重试，完成后支持逐张下载与客户端打包 ZIP 下载（`fflate`）。

**用户故事**：作为有 200 个 SKU 图的电商卖家，我希望一次丢一批图、喝口咖啡回来全部下好，单张失败也不影响其他图。

**AC**：
- **AC1（队列）**：Given 用户一次投放 20 张，Then 队列逐张处理（同时推理数 = 1），每张显示 等待/处理中/完成/失败 四态与独立进度。
- **AC2（隔离失败）**：Given 队列中第 7 张因图片损坏失败，Then 其余 19 张正常完成，第 7 张显示失败原因并单独提供 Retry。
- **AC3（ZIP）**：Given ≥1 张完成，When 点击 Download all as ZIP，Then 客户端生成 `bgoff-batch-{日期}.zip`，文件为各图全尺寸 PNG，过程无上传。
- **AC4（上限）**：Given 投放第 21 张，Then 拒绝并提示"Free local batch handles up to 20 images per run — run again for the rest."
- **AC5（耗时预算）**：Given 20 张 ≤2000×2000 图片在基准机型上，Then 全队列完成 ≤100s（单张 ≤5s × 串行）。

---

### P1-2 背景替换（纯色 / 自定义图）

**描述**：结果区在 Transparent/White 之外增加：8 色预设色板 + 自定义 color picker + 本地自定义背景图（cover/contain 缩放）。全部本地合成。

**用户故事**：作为社媒运营，我想给产品图换个品牌色或场景底图直接发布，不再打开修图软件。

**AC**：
- **AC1（预设色）**：Given 抠图结果，When 选任一预设色，Then 300ms 内预览更新，导出背景为该纯色且不透明。
- **AC2（自定义图）**：Given 用户选择本地背景图，Then 按 cover 模式铺满画布（输出尺寸=前景尺寸）；提供 cover/contain 切换，contain 时留边填充透明。
- **AC3（零上传）**：Given 使用自定义背景图，When 合成导出，Then 该背景图同样无任何上传（网络面板验证）。
- **AC4（导出格式）**：Given 背景为不透明（纯色/图片），Then 下载默认 PNG；P2 再评估 JPG（质量 92）选项以减小体积。

---

### P1-3 历史记录（IndexedDB 本地）

**描述**：本地保存最近 30 条处理记录（256px WebP 缩略图 + 结果 PNG blob，总配额 50MB，LRU 淘汰），index 页提供"Recent"横向条，点击可回看、重下载、换背景。提供一键清空。

**用户故事**：作为用户，我手滑关了标签页，希望能找回刚才抠好的图，而不用重新上传。

**AC**：
- **AC1（写入）**：Given 每次成功抠图，Then 记录（时间、尺寸、缩略图、结果 blob）写入 IndexedDB；总数超 30 或总量超 50MB 时淘汰最旧记录。
- **AC2（回看）**：Given 点击任一历史缩略图，Then 恢复该结果到结果区（可再下载/换背景），不重新推理。
- **AC3（隐私模式降级）**：Given 浏览器隐私模式（Safari ITP / Firefox private）下 IndexedDB 不可用或会话级失效，Then 静默禁用历史功能且不影响核心流程（上传区下方显示一行说明即可）。
- **AC4（清空）**：Given 用户点击 Clear history，Then 确认后删除全部记录（二次确认文案需说明"仅清除本地，服务器本无数据"）。

---

### P1-4 PWA

**描述**：可安装 Web App：manifest + Service Worker；App shell cache-first，模型资源版本化 cache-first；二访后离线全流程可用。

**AC**：
- **AC1（可安装）**：Given Chrome/Edge 桌面或 Android 访问，Then 地址栏出现安装入口；manifest `theme_color=#0d1117`、`background_color=#0d1117`、提供 192/512px 图标与 maskable 图标。
- **AC2（离线可用）**：Given 用户已完成过一次抠图（模型已缓存），When 断网后再次打开站点并抠图，Then 全流程成功（含历史记录），无网络错误。
- **AC3（更新）**：Given 新版本部署，Then SW 采用版本号比对，下一次访问静默更新，用户无感知。
- **AC4（iOS）**：Given iOS Safari 访问，Then 提供 apple-touch-icon 与 standalone 显示 meta，可"添加到主屏幕"。

---

### P2-1 API（付费，服务端推理）

**描述**：REST API `POST /v1/remove-bg`，API Key 鉴权，按张计费。**必须与"零上传"工具明确隔离**：API 是用户主动选择的上传型付费服务，工具页永不引导、永不默认上传。

**AC**：
- **AC1（鉴权与配额）**：Given 无效 Key，Then 返回 401；Given 超出套餐配额，Then 返回 429 + 余量说明。
- **AC2（SLA）**：Given ≤25MB 图片，Then P95 处理 ≤8s；错误响应含 machine-readable code 与用户可读 message。
- **AC3（隔离声明）**：Given 用户位于工具页，Then 任何 UI 都不暗示图片会上传；API 仅出现在独立 /api 文档页与 about。
- 交付物：OpenAPI 文档、curl/Python/Node 示例、免费试用额度（50 张）。

### P2-2 账号与订阅

**描述**：仅服务于 API/云加速（本地工具永远免费无上限，不做本地功能付费墙）。Stripe Checkout，两档：Free（API 试用额度）、Pro（$9/月，1,000 API credits + 批量云端加速）。

**AC**：
- **AC1（不碰核心流程）**：Given 未订阅用户使用本地工具，Then 功能与体验与付费用户完全一致（无任何降级、无 upsell 插屏；仅结果区下方一条静态文字链接）。
- **AC2（支付）**：Given 订阅成功，Then credits 即时到账，发票邮件由 Stripe 发出；取消立即停止续扣。

### P2-3 多语言

**描述**：默认英文；二期德/西/日/葡（BR）/简中。UI 文案 i18n 化，长内容页（alternative 对比文）人工本地化，`hreflang` 全量配置。

**AC**：
- **AC1（hreflang）**：Given 任意语言版本页面，Then `<link rel="alternate" hreflang>` 指向所有版本含 `x-default`。
- **AC2（工具词本地化）**：Given 德语站上线，Then 工具页 title 等于本地化关键词调研产出的德语主词，而非机翻英文 title。

---

## 4. 非功能需求（NFR）

### 4.1 性能
| 指标 | 目标 | 验证方式 |
|---|---|---|
| 模型首次加载 | ~40MB，全程有进度提示（0–100%），中断可重试；缓存后二次加载 <2s 且 0 请求 | DevTools + 弱网模拟（Fast 3G） |
| 单张抠图耗时 | ≤5s（≤2000×2000px，2020 级笔记本）；>5s 时文案预告"this may take up to 30s for large images" | Playwright 基准脚本 |
| Web Vitals（移动端 4G） | LCP <2.5s、CLS <0.1（结果区出现不得推动布局，预留占位高度）、INP <200ms | CrUX / Lighthouse ≥90 |
| 首屏 JS | ≤60KB gzipped（模型库必须动态 `import()`，不进首屏 bundle） | bundle 分析 |
| 可交互时点 | dropzone 在模型加载完成前即可点击/拖拽（模型懒加载在首次提交后启动） | 手动验证 |

### 4.2 SEO（每页必填四件套 + Schema）
每个页面必须具备且唯一：`<title>`、`<meta name="description">`、`<link rel="canonical">`、完整 OG 标签（`og:title/og:description/og:image/og:url`）+ `twitter:card=summary_large_image`。

| 页面 | Title（现稿已定，勿随意改） | Schema（JSON-LD） |
|---|---|---|
| / | Free Background Remover — Remove BG Online, No Signup, No Upload \| BGOff | `WebApplication`（offers price 0）+ `Organization` |
| /remove-bg-alternative.html | 7 Best remove.bg Alternatives After Its Shutdown (2026) \| BGOff | `Article` + `FAQPage`（FAQ 区块一问一答映射）+ `BreadcrumbList` |
| /privacy.html | Privacy Policy — Your Photos Never Leave Your Device \| BGOff | `WebPage` |
| /batch.html | Bulk Background Remover — Batch Remove Backgrounds Free \| BGOff | `WebApplication` |
| /about.html | About BGOff — The Privacy-First remove.bg Alternative | `AboutPage` + `Organization` |

附加要求：`sitemap.xml`（上线 24h 内提交 GSC）+ `robots.txt`；结构化数据通过 Rich Results Test 0 error；对比页事实性声明（价格、尺寸限制）标注"Updated December 2026"并随竞品变动更新（内容保鲜 = 排名保鲜）。

### 4.3 隐私（产品级承诺，写进 Privacy 页并可验证）
1. **零上传**：工具页图片处理 100% 本地，Network 面板可复现验证（AC 见 P0-1）。
2. **无追踪**：不设追踪 Cookie、无像素、无指纹。分析仅用无 Cookie 的聚合统计（如 Plausible/self-hosted Umami），且不记录任何图片相关数据。
3. **存储透明表**：Privacy 页列出全部本地存储（localStorage 偏好、IndexedDB 历史、Cache Storage 模型）及各自用途与清除方法。
4. **CSP**：`default-src 'self'` 白名单（模型 CDN→M1 后收窄为 self）；`connect-src` 禁止任意第三方。
5. **合规姿态**：因不收集个人数据，GDPR/CCPA 合规成本极低；Privacy 页以英文直白表述（"We can't see your images. They never leave your device."）。

### 4.4 浏览器兼容
| 浏览器 | 最低版本 | 说明 |
|---|---|---|
| Chrome / Edge | ≥90 | 主目标 |
| Firefox | ≥90 | WASM 支持 OK；隐私模式 IndexedDB 降级（见 P1-3 AC3） |
| Safari | ≥15（macOS/iOS） | 需实测 onnxruntime-web 兼容性；不支持则明确提示 |
| 不支持 | IE 全版本、Safari <15、无 WASM 环境 | 显示 AC4 降级提示 |

验收方式：BrowserStack 五端冒烟 + 真机 iPhone SE（最低配基准）。

---

## 5. 成功指标

### 北极星指标
**周完成抠图数（= 周下载动作数）**。只用下载定义"完成"，预览不算。

### SEO 指标（GSC）
| 指标 | 目标 | 时限 |
|---|---|---|
| GSC 收录 | 5 个核心页 100% 收录（site: 指令 + GSC 网页报告双重验证） | sitemap 提交后 7 天 |
| "remove bg alternative" 词族 7 日点击 | ≥300 次（抓窗口期） | alternative 页被收录后首个 7 天 |
| 主词族排名 | "remove.bg alternative" 进入前 20 | 30 天 |
| 品牌词 | "bgoff" 出现搜索量且排名第 1 | 30 天 |

### 转化漏斗（无 Cookie 聚合事件：landing / upload / download）
| 漏斗环节 | 目标 | 依据 |
|---|---|---|
| 访客 → 上传 | ≥30% | 工具意图流量基准 |
| 上传 → 下载 | ≥70% | 下载是唯一出口，失败率须压在 2% 以下 |
| 访客 → 下载（综合转化） | ≥15%，对齐 17% 标杆 | Soundboost 免注册案例 |
| 技术保障指标 | 推理失败率 <2%；前端 JS 错误率 <0.5% | 错误聚合 |

### 里程碑
- **M0（D0，已完成草稿）**：index + alternative 双页上线（P0）。
- **M1（D+7）**：privacy/about/sitemap/GSC/schema 补齐；模型资源决定自托管；P0 五项 AC 全绿。
- **M2（D+14）**：批量 + 历史 + PWA 上线（P1 全部 AC 验收）。
- **M3（D+30）**：API waitlist 上线；订阅与多语言立项评审。

### 风险与对策
| 风险 | 对策 |
|---|---|
| 内容站抢先固化 alternative 排名（窗口 ≈1 周） | M1 七天内完成收录；对比页用实测数据差异化（工具 + 真实测评混合站定位） |
| CDN（jsdelivr）单点故障 = 核心功能瘫痪 | M1 模型自托管；SW 缓存兜底 |
| 本地模型（IS-Net）质量低于 remove.bg 云端专有模型 | 对比页诚实标注 trade-off；"隐私 + 全尺寸免费"换"极致发丝级质量"的定位不漂移 |
| remove.bg 商标风险 | 域名/品牌不含 removebg；alternative 页仅作事实性对比（nominative fair use），不模仿其 VI |
| 模型商用许可未确认 | M1 前完成 @imgly 包与底层模型 license 法务确认，必要时切换 rembg+ONNX 方案 |

---

## 6. 附录：需求追溯

- 选词与 SERP 结论 → `keywords/keyword-plan.md`
- P0 视觉与文案规范 → `docs/UI-DESIGN.md`
- 现有实现基线 → `site/index.html`、`site/remove-bg-alternative.html`（P0-1/2/3/4 已有草稿实现，AC 为其验收依据）
