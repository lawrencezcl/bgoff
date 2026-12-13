# BGOff 上线传播套件（2026-12-13）

站点：https://bgoff.win（GitHub: lawrencezcl/bgoff，CF Pages 项目 bgoff）

## 已自动完成 ✅
- [x] Cloudflare Pages 部署 + 自定义域 bgoff.win / www（SSL、COOP/COEP/CSP 安全头）
- [x] IndexNow 提交 4 个 URL（Bing/Seznam/Yandex，key: 2e9cb87070530ac01a458698a8292ba5）
- [x] sitemap.xml / robots.txt / canonical / OG / JSON-LD 全部指向 bgoff.win
- [x] IndexNow key 文件已部署并验证 200

## 需要你手动做的（各 5 分钟，我没有你的账号授权）

### 1. Google Search Console（最重要）
1. https://search.google.com/search-console → 添加资源 `bgoff.win`（域资源最佳）
2. DNS 验证：按提示加 TXT 记录（域名在 Cloudflare，一分钟搞定）或告诉我，我帮你加
3. 验证后 → 索引 → 提交 sitemap：`https://bgoff.win/sitemap.xml`
4. 用「网址检查」手动请求编入首页 + alternative 页

### 2. Bing Webmaster Tools
- https://www.bing.com/webmasters → 可直接用 GSC 导入，sitemap 同一地址

### 3. Product Hunt
文案（英文）：
> **BGOff — Free background remover that never uploads your photos**
> remove.bg shut down on Dec 1, 2026. BGOff is its privacy-first successor: one-click background removal that runs 100% in your browser (WebAssembly). No signup, no watermark, full-size PNG, and your images never leave your device.
标签：artificial-intelligence, productivity, photography
建议：周二–周四 00:01 PT 发布；maker 评论里讲 remove.bg 关停的故事

### 4. Hacker News（Show HN）
标题：`Show HN: BGOff – free background remover that runs entirely in your browser`
正文要点：remove.bg 关停背景 → @imgly/background-removal WASM → 零后端零上传 → Cloudflare Pages。注意：避免营销腔，HN 吃技术细节（SW 缓存模型、OffscreenCanvas 内存策略、COEP 决策）

### 5. Reddit（选择 2–3 个）
- r/WebApps、r/InternetIsBeautiful：一句话 + 演示 GIF
- r/ecommerce、r/EtsySellers：角度=免费产品图抠图，强调不上传（客户图隐私）
- r/removebg 相关求助帖逐条真实回复（截图工具 + 无垃圾话）

### 6. GEO 优化（AI 搜索引用）
对比页已按「事实 + 日期戳 + 表格」写法。一周后用 ChatGPT/Perplexity 问 "best free remove.bg alternative" 检查是否被引用；未引用则在 tool-proof/dodolaunch 类对比文下真实留言补充实测数据（附链接）。

## 埋伏长尾（本周内页，pi 可批产）
- `remove background from image free no watermark`
- `bulk background remover free`
- `remove.bg vs canva`（关停后对比意图强）
- 小语种纯血版：西语/葡语版工具页（SERP 空位已验证方向）

## M1 待办
批量处理队列、IndexedDB 历史、PWA 安装提示、模型同域 vendor 化、Playwright E2E
