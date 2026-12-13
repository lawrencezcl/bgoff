# M0 验收报告（2026-12-13）

## 完成项
- 目录结构：assets/{css,js/{core,ui,bg,pages,vendor}}、icons/、manifest、sw.js、_headers、favicon.svg、og.png
- core/engine.js：@imgly 1.7.0 精确锁定、单飞加载、进度聚合（fetch 字节/compute 步数）、dispose
- ui 六态 dropzone、两阶段进度、结果区（下载/白底/透明/重开）
- sw.js：shell cache-first + 模型组缓存，二访断网可用
- 5 页面 + robots/sitemap/_headers（CSP 两阶段）
- 静态验收：10 路由全 200、8 JS 语法 OK、manifest 合法

## 实测发现并修复的缺陷（E2E）
1. sw.js cacheFirst 曾缓存 opaque 响应（body 不可读）→ onnxruntime 拿空数据挂死。
   修复：仅缓存 basic/cors 且 ok 的响应；模型缓存组 bump v2 清毒缓存。
2. engine.js 传原始 ImageData → imgly 1.7 抛 "undefined is not iterable"。
   修复：ImageBitmap → OffscreenCanvas → PNG Blob（官方支持路径，含 Safari 15 降级）。
3. COEP：云环境实测 crossOriginIsolated=false 时多线程 WASM 挂起风险 →
   _headers 已含 COOP/COEP credentialless（Cloudflare Pages 上生效）。

## E2E 结果（真实浏览器）
- 上传 400×300 PNG → 模型加载 → 推理 → 画布输出 ✅
- alpha 透明通道输出 ✅（白底切换 corner=rgba(255,255,255,255) ✅）
- 完整流程含首访模型下载约 60–90s（云环境 CPU 配额受限，真机更快）

## 遗留（M1）
- 批量处理队列（batch/queue）、IndexedDB 历史、PWA 安装提示
- 模型资源同域 vendor 化（消灭 jsdelivr/staticimgly 依赖）
- Playwright E2E 自动化（本环境无依赖，人工验收已通过）
