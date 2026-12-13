/**
 * BGOff Service Worker（SYSTEM-DESIGN §3.1 / §3.4，M0 范围）。
 *
 * 策略（M0）：
 *  - app shell（同源静态文件）：cache-first + 未命中回源回填；缓存组名带版本，
 *    部署新版 → 本文件字节变化 → 新 SW install 预缓存新 shell → skipWaiting →
 *    activate 删除旧版本组（R9 更新事故对冲）。
 *  - M1 起模型资源全部同域自托管（/assets/model/ + /assets/lib/），无第三方域
 *    `bgoff-models-v{N}`，cache-first + 运行时回填 → 二访断网可用（P0-1 AC3）。
 *  - /sw.js 与 /manifest.webmanifest 永不缓存（保更新通道，§3.4 路由表）。
 *  - 消息 PRECACHE_MODELS：首次推理成功后由页面触发，预热模型入口 URL（L3 显式预热；
 *    权重文件在首次真实请求时由 fetch 回填捕获——成功抠过一张图即获得离线能力）。
 *
 * 降级链（§3.1）：SW 注册失败/不支持 → 静默退回 L1 HTTP 缓存，核心流程不受损。
 */

/* 部署新版本时必须递增：v1.0.0 → v1.0.1 …（缓存组换名，自动淘汰旧版） */
const SHELL_VERSION = 'v1.2.2-m1';
const SHELL_CACHE = `bgoff-shell-${SHELL_VERSION}`;
/** 模型缓存组：同域 vendor 化后，权重文件为 immutable 静态资产；目录内容变化才 bump v{N} */
const MODELS_CACHE = 'bgoff-models-v3';

/** M1：模型资源已全部同域自托管（/assets/model/），不再有任何第三方模型域 */
const MODEL_ORIGINS = new Set();

/** 模型预热清单（同域；与 assets/js/core/engine.js 的 ENGINE_WARMUP_URLS 保持一致） */
const MODEL_WARMUP_URLS = [
  '/assets/lib/imgly-background-removal.mjs',
  '/assets/model/resources.json',
];

/** app shell 预缓存清单（部署物全集；新增页面/模块时同步维护） */
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/batch.html',
  '/remove-bg-alternative.html',
  '/remove-bg-alternative-ja.html',
  '/remove-bg-alternative-es.html',
  '/remove-bg-alternative-de.html',
  '/removebg-shutdown.html',
  '/unscreen-alternative.html',
  '/remove-background-from-photo.html',
  '/ai-photo-editor.html',
  '/transparent-background-maker.html',
  '/privacy.html',
  '/404.html',
  '/assets/css/base.css',
  '/assets/css/tool.css',
  '/assets/css/content.css',
  '/assets/css/batch.css',
  '/assets/js/core/engine.js',
  '/assets/js/core/image.js',
  '/assets/js/ui/dropzone.js',
  '/assets/js/ui/progress.js',
  '/assets/js/ui/result.js',
  '/assets/js/ui/install.js',
  '/assets/js/bg/compositor.js',
  '/assets/js/batch/queue.js',
  '/assets/js/batch/zip.js',
  '/assets/js/vendor/fflate.js',
  '/assets/js/storage/history.js',
  '/assets/js/pages/index.js',
  '/assets/js/pages/batch.js',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/og.png',
];

self.addEventListener('install', (/** @type {InstallEvent} */ event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL_ASSETS);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (/** @type {ExtendableEvent} */ event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, MODELS_CACHE]);
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((n) => n.startsWith('bgoff-') && !keep.has(n))
        .map((n) => caches.delete(n))
    );
    await self.clients.claim();
  })());
});

/**
 * cache-first：命中直接回；未命中回源并回填（shell 组回填同源静态文件；
 * 模型组回填 CDN 资源）。sw.js / manifest 永不缓存。
 * @param {string} cacheName
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function cacheFirst(cacheName, request) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  // 只缓存可读 body 的响应：opaque(no-cors) 响应 body 不可读，
  // 缓存它们会让 onnxruntime 拿到空数据挂死（已实测踩坑，勿回退）
  if (response && (response.type === 'basic' || response.type === 'cors') && response.ok) {
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (/** @type {FetchEvent} */ event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  if (request.headers.has('range')) return; // Range 请求不劫持

  // 更新通道永不缓存（§3.4 路由表）
  if (url.origin === self.location.origin) {
    if (url.pathname === '/sw.js' || url.pathname === '/manifest.webmanifest') return;
    event.respondWith(cacheFirst(SHELL_CACHE, request));
    return;
  }
  if (MODEL_ORIGINS.has(url.origin)) {
    event.respondWith(cacheFirst(MODELS_CACHE, request));
  }
});

/** L3 显式预热（§3.1）：首次推理成功后由页面 postMessage 触发 */
async function precacheModels() {
  const cache = await caches.open(MODELS_CACHE);
  let cached = 0;
  for (const url of MODEL_WARMUP_URLS) {
    try {
      if (await cache.match(url)) { cached += 1; continue; }
      const res = await fetch(url);
      if (res.ok) {
        await cache.put(url, res);
        cached += 1;
      }
    } catch { /* 单个失败不影响其余（有部分缓存 → 尝试继续，§3.1 降级链） */ }
  }
  return cached;
}

self.addEventListener('message', (/** @type {ExtendableMessageEvent} */ event) => {
  if (event.data && event.data.type === 'PRECACHE_MODELS') {
    event.waitUntil(
      precacheModels().then((cached) => {
        /** @type {Client} */ (event.source)?.postMessage({
          type: 'PRECACHE_MODELS_DONE',
          cached,
          total: MODEL_WARMUP_URLS.length,
        });
      })
    );
  }
});
