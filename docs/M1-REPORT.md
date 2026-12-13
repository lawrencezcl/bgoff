# M1 报告（2026-12-13）

## 完成项
1. 模型同域 vendor 化（关键修复）：/assets/model/ 22 分块逐字节校验 + /assets/lib/{imgly,ort,ort.jsep}.mjs；删除 importmap/es-module-shims；CSP 收窄 connect-src 'self'；quint8 44MB（fp16 减半）。修复第三方 CDN 被墙导致「无法下载模型」。
2. 批量处理：batch.html + queue.js（串行并发=1）+ zip.js（fflate 本地 vendor）；失败单张跳过。
3. 本地历史：IndexedDB 最近 20 条（缩略图/尺寸/时间），结果区历史抽屉可恢复显示，fail-soft。
4. PWA：install.js（beforeinstallprompt → Install 按钮；iOS beforeunload 替代）。
5. SW v1.2.0-m1 预缓存全集；全路由本地 200；运行时零第三方 URL（fflate 仅 vendor 注释）。

## 已知限制
- 云环境 headless 浏览器推理 E2E 不稳（容器内存），生产推理验证依赖真机
- quint8 质量略低于 fp16（可接受；可后续加质量切换开关）
