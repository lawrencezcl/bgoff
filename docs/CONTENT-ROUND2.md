# CONTENT-ROUND2 — shutdown 长文 + 小语种本地化 + 全站联动（2026-12-13）

角色：SEO/本地化内容工程师。目标站：BGOff（https://bgoff.win）。骨架/样式复用 `site/remove-bg-alternative.html`（同 header/footer、head 结构、content.css）。

## 新增/变更页面

### 1. 小语种本地化版 ×3（任务 1）
| 文件 | lang | 标题（当地搜索表达，非直译） |
|---|---|---|
| `remove-bg-alternative-ja.html` | ja | remove.bgの代わりに使える無料候補7選【2026年版】 |
| `remove-bg-alternative-es.html` | es | 7 alternativas a remove.bg gratis tras su cierre (2026) |
| `remove-bg-alternative-de.html` | de | remove.bg Alternative kostenlos: 7 beste Tools (2026) |

- 正文完整翻译；标题/用词按当地 SERP 习惯改写（日语「代わり/候補/透かし/登録不要」、西语 «quitafondos/sin registro/marca de agua»、德语 „ohne Anmeldung/Vollgröße/Sie-Form“、MEZ 时区、„…“ 引号）。
- **数据纪律**：对比表结构（7 行 × 7 列）与全部数值逐一对应英文版；"varies"→変動あり/varía/variiert；日期戳 2026-12-13 保留；**零新增、零编造**。
- 每页：canonical=self、lang/og:locale 对应（ja_JP/es_ES/de_DE）、og:locale:alternate 三连、语言切换行、本地化导航（含 shutdown 链接 + 语言互链）。
- JSON-LD（Article+FAQPage+BreadcrumbList）保留，`inLanguage` 对应；FAQ 与页面 h3/p **逐字映射**（脚本校验通过）。

### 2. `removebg-shutdown.html` — 英文长文（任务 2，~1,400 词）
Title (58c): remove.bg Shut Down: What Happened to Your Credits | BGOff
H1: remove.bg Shut Down: What Happened and Where Your Credits Went (December 2026)

**仅引用已确认事实**（4 条核心事实全部落位）：
1. 2026-12-01 09:00 CET 关闭 ✓（时间线 + hl-box）
2. 站点 301 → Canva 背景移除器 ✓
3. **API 页 301 → Leonardo.Ai**（时间线、受影响人群、旧链接、account/credits、FAQ Q1 五处落位；附事实性注解 "Canva's AI image platform"）
4. **未用积分作废**（hl-box、timeline、account/credits、FAQ refund 答、定价表脚注——不做退款猜测，写明 "cannot be redeemed, transferred or refunded through remove.bg"）

结构：状态 hl-box → What happened & when（时间线 4 bullets）→ **Who is affected**（免费预览/订阅/PAYG/API 开发者/旧链接点击 五类人群）→ Account & unused credits → 旧链接去向 → 免费档真相（612×408）→ remove.bg vs Canva 对比表 → **迁移选项表**（7 行，逐格复用对比页事实：BGOff/iLoveIMG/Canva/removal.ai/Pixelcut/Photoroom/Adobe Express，按使用场景匹配）→ 定价历史表 → FAQ×6 + CTA。
FAQ（与 FAQPage JSON-LD 逐字一致）：Did remove.bg shut down? / **What happens to my account?** / **Will remove.bg refund my unused credits?**（No + 作废事实）/ **Is remove.bg coming back?**（No + 事实）/ Was remove.bg free to use? / Best free replacement?
内链：/remove-bg-alternative.html（对比+迁移表两处）· / · /remove-background-from-photo.html · /batch.html · /transparent-background-maker.html。
JSON-LD：Article（inLanguage en, datePublished/Modified 2026-12-13）+ BreadcrumbList + FAQPage。EN-only，无 hreflang（正确——仅 alternative 四页簇需要）。

## 全站联动（任务 3）
| 文件 | 修改 | 状态 |
|---|---|---|
| `sitemap.xml` | 追加 4 URL（ja/es/de/shutdown，lastmod 2026-12-13，monthly，0.7/0.8）→ **12 URL** | ✅ well-formed |
| `sw.js` | SHELL_ASSETS +4（3 语言版 + shutdown）；SHELL_VERSION `v1.2.1-m1` → **`v1.2.2-m1`**；`node --check` 通过 | ✅ |
| 全部 12 个带 `.site-nav` 的页面 | header 导航追加 **4 个新链接**：remove.bg Shutdown + 日本語/Español/Deutsch（自标语言标签，互指全部 4 页；语言版页面同样互链）。横滚方案不变——`.site-nav` 为 `overflow-x:auto`，并列链接自然横滚，**未加下拉、未改 CSS** | ✅ |
| `remove-bg-alternative.html` | 补 hreflang 五向（en/ja/es/de/x-default）+ `inLanguage: en` + og:locale:alternate×3 + "Also available in" 语言行 + 正文指向 shutdown 长文的 contextual link | ✅ |
| `_headers` / `robots.txt` | 无改动（`/*.html` 通配已覆盖新页；CSP 不受影响，新页无 JS/第三方资源） | — |

## 自测结果（任务 4，脚本全绿）
- ✅ XML：sitemap.xml 解析通过（12 URL，4 新 URL 在列）
- ✅ JSON-LD：5 页 @graph 全部 JSON.parse 通过；FAQPage 与页面 h3/p 逐字映射校验通过；Article inLanguage/mainEntityOfPage/canonical 逐页核对
- ✅ hreflang：alternative 四页簇互指完全一致（en/ja/es/de/**x-default→英文版** 五向），四页 found 集合逐字相等
- ✅ 内链：全站 `href="/..."` 目标全部存在，无断链
- ✅ 导航：12 页 site-nav 均含 4 个新链接；每页 aria-current 恰 1 处
- ✅ 事实核查：shutdown 页含全部 4 条确认事实关键词（Leonardo.Ai / 9:00 CET / forfeited / 612×408 / 301）
- ✅ title ≤65c（de 66c→61c 修正；shutdown 58c）

## 待办（后续轮次）
- GSC 提交 4 个新 URL + IndexNow；hreflang 报告观察互认
- ja/es/de shutdown 版是否补齐：视 EN 版收录与流量决定（本地化成本高于对比页，先观察）
- `remove.bg vs Canva` 独立对比页（keyword plan 埋伏清单下一项）
- shutdown 页的迁移选项表如竞品数据更新，与 alternative 页同步改（单一事实源 = 对比页）
