# CONTENT-ROUND1 — 趋势长尾内容页清单（2026-12-13）

角色：内容工程师 + SEO。目标站：BGOff（https://bgoff.win，免费浏览器本地抠图，暗色主题）。
样式/骨架参考：`site/remove-bg-alternative.html`（同 header/footer、同 head 结构、同 CSS）。

## 新增页面（3 个，全部 canonical = https://bgoff.win/...）

### 1. `site/remove-background-from-photo.html` — 教程型
- **Title** (63c): How to Remove the Background from a Photo (3 Free Ways) | BGOff
- **Description** (184c): 三种免费方法概述（BGOff 一键 / 手机内置 / GIMP），checked December 2026
- **结构**: TL;DR hl-box → Method 1 BGOff（4 步 + 2 截图占位 + 文内 CTA）→ Method 2 手机（iPhone iOS16+ 长按抬升主体；Android 按厂商 hedge：Samsung Gallery / Google Magic Eraser 只做物体清除）→ Method 3 GIMP（4 步：Add Alpha Channel → Fuzzy Select → Clear → Export PNG）→ 方法对比表 → FAQ ×5
- **截图占位**: 5 处 `.shot-note`（新增 CSS 类，虚线框文字描述，后续换真实 `<img>`）
- **JSON-LD**: Article + BreadcrumbList + FAQPage（@graph；FAQ 与页面 `<h3>/<p>` 逐字映射，已脚本校验）
- **CTA**: Method 1 cta-box → `/`（首页工具）+ FAQ 内链 `/transparent-background-maker.html`

### 2. `site/ai-photo-editor.html` — 列表型
- **Title** (48c): 5 Best Free AI Photo Editor Tools (2026) | BGOff
- **Description** (168c)
- **结构**: Quick picks hl-box → 对比表（Free to use / Account / Watermark / Best for；BGOff 行高亮）→ 5 工具各 2-3 句事实描述（BGOff / Canva / Pixlr / Photoroom / Adobe Express）→ How we picked → Bottom line + CTA
- **事实纪律**: 标注 "Checked December 2026"（meta + 表格脚注）；价格仅引用本站已核实的 Photoroom 信息且不写具体数字（"Pricing exists but changes"）；未发布一致数据的列标 "varies" 不猜测；与 `remove-bg-alternative.html` 已核实口径保持一致（Canva 免费 HD 下载受限 / Adobe Express 每日额度 50MB / Photoroom 免费≈试用）
- **JSON-LD**: Article + BreadcrumbList（列表页无 FAQ，不加 FAQPage）

### 3. `site/transparent-background-maker.html` — 意图型
- **Title** (60c): How to Make a Transparent Background (Free, 3 Steps) | BGOff
- **Description** (188c)
- **结构**: PNG alpha 原理简述（0–255 alpha、JPEG 无 alpha、棋盘格≠文件内容）→ 3 步教程（Open → Drop → Download PNG，1 处截图占位）→ CTA → 常见用途 电商（注明 Amazon 主图需纯白的政策方向，透明 PNG 用于副图/合成）/贴纸/设计 → FAQ ×4
- **JSON-LD**: Article + BreadcrumbList + **HowTo**（3 步与页面教程逐字对应）+ FAQPage（逐字映射，已脚本校验）

## 全站联动修改

| 文件 | 修改 |
|---|---|
| `site/index.html` `batch.html` `privacy.html` `404.html` `remove-bg-alternative.html` `unscreen-alternative.html` | header 导航并列追加 3 个链接（Remove Background / AI Photo Editor / Transparent BG）。**未用下拉**：`.site-nav` 为 `overflow-x:auto`，绝对定位下拉会被裁剪；并列链接 + 横向滚动是现有样式的安全解 |
| `site/assets/css/content.css` | 新增 `.shot-note` 截图占位样式（虚线边框/暗色底/13px muted；全部走 CSS 变量，无内联样式，兼容 CSP style-src 'self'） |
| `site/sitemap.xml` | 追加 3 个 URL（lastmod 2026-12-13, monthly, 0.8）→ 共 8 URL，well-formed ✅ |
| `site/sw.js` | SHELL_ASSETS 追加 3 个页面；SHELL_VERSION `v1.2.0-m1` → **`v1.2.1-m1`**（shell HTML 变更，bump 保证老客户端刷新导航） |
| `site/_headers` | 无改动（`/*.html` 通配已覆盖；新页无 JS、无第三方资源，CSP 不受影响） |
| `site/robots.txt` | 无改动（Sitemap 指向已存在） |

## 自测结果（2026-12-13）

- ✅ XML：sitemap.xml 解析通过（8 URL）
- ✅ JSON-LD：3 页 `@graph` 全部 JSON.parse 通过；FAQPage/HowTo 内容与页面可见文本逐字映射校验通过（脚本 strip-tag 比对；修复 1 处 Q3 JSON-LD 缺句）
- ✅ JS：`node --check sw.js` 通过（唯一被改动的 JS）
- ✅ 内链：全站页面 `href="/..."` 目标全部存在，无断链
- ✅ SEO 字段：每页 title/description/canonical/OG 全套齐备；title ≤65c、description 168–188c
- ✅ aria-current：每页恰 1 处（404 除外，沿用原设计）
- ✅ 无编造数据：AI 工具列表页仅描述可公开核实的事实，未发布一致的项标 "varies"，价格不新增具体数字；页面无 JS，无需 node --check HTML

## 待办（后续轮次）
- 截图占位 `.shot-note` 换成真实界面截图（带 alt、懒加载、宽高属性防 CLS）
- 部署后在 Google Search Console 提交 3 个新 URL + IndexNow 通知
- 观察 2-4 周排名，决定是否为 `ai-photo-editor.html` 增补 FAQPage
