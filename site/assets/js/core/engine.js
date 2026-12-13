/**
 * core/engine.js — 模型加载与抠图引擎封装（SYSTEM-DESIGN §2.2）。
 *
 * 全站唯一接触 @imgly/background-removal / onnxruntime-web 的模块：
 *  - WASM 特征检测（P0-1 AC4）；
 *  - 模型单飞加载（并发去重，防双下载 80MB）；
 *  - 进度聚合：@imgly progress(key, cur, tot) 按 key 分文件记录，
 *    `fetch:*` 键为字节数 → Σcur/Σtot 输出 0–100% 总进度（'model' 阶段）；
 *    `compute:*` 键为步数（0..4/4）→ 归入 'infer' 阶段（推理本身无进度语义）；
 *  - remove()：ImageBitmap → ImageData 适配（@imgly 1.7.0 的 imageSourceToImageData
 *    仅接受 string/URL/ArrayBuffer/TypedArray/Blob/ImageData，不收 ImageBitmap）；
 *  - dispose() 资源释放。
 *
 * M0：动态 import jsDelivr 的 @imgly@1.7.0（URL 精确锁定，禁止 ^/latest 浮动，
 *     模型权重走 @imgly 数据 CDN 默认 publicPath）；
 * M1：改同域 vendored bundle（本模块是 M0/M1 差异的唯一封装点，ADR-2/ADR-4）。
 *
 * 引擎内部不访问 DOM（document 仅在无 OffscreenCanvas 的旧浏览器 fallback 中使用）。
 */

/** @typedef {'model' | 'infer'} Phase */

/** @typedef {(phase: Phase, percent: number) => void} EngineProgress percent: 0–100 */

/** @typedef {{ bitmap: ImageBitmap, width: number, height: number }} RemoveResult */

/** @typedef {{ publicPath?: string, device?: 'cpu' | 'gpu' }} EngineConfig */

/** @typedef {{ isSupported(): boolean, load(onProgress?: EngineProgress): Promise<void>, remove(input: ImageBitmap, onProgress?: EngineProgress): Promise<RemoveResult>, dispose(): void }} BackgroundRemovalEngine */

/** 精确锁定版本（R2 版本漂移风险对冲；CI 静查无未锁版本 URL） */
const IMGLY_VERSION = '1.7.0';
const ORT_VERSION = '1.21.0';

/** @imgly 库 JS（jsDelivr，动态 import 不进首屏） */
const IMGLY_MODULE_URL =
  `https://cdn.jsdelivr.net/npm/@imgly/background-removal@${IMGLY_VERSION}/dist/index.mjs`;

/** @imgly 数据 CDN（v1.7 默认 publicPath；M1 收敛为 '/assets/model/v1/' 同域） */
const DEFAULT_PUBLIC_PATH =
  `https://staticimgly.com/@imgly/background-removal-data/${IMGLY_VERSION}/dist/`;

/** SW 预热清单（sw.js 的 MODEL_WARMUP_URLS 与此保持一致） */
export const ENGINE_WARMUP_URLS = [
  IMGLY_MODULE_URL,
  `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort.min.mjs`,
  `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/ort.webgpu.min.mjs`,
];

/** WASM / createImageBitmap / canvas 2D 特征检测（P0-1 AC4：不支持 → 显式 unsupported 态） */
function detectSupported() {
  try {
    if (typeof WebAssembly === 'undefined' || typeof WebAssembly.instantiate !== 'function') return false;
    if (typeof createImageBitmap !== 'function') return false;
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('2d'));
  } catch {
    return false;
  }
}

/**
 * ImageBitmap → PNG Blob（@imgly 官方支持的输入类型）。优先 OffscreenCanvas
 * （离主线程），Safari 15 无 OffscreenCanvas 2D 时退化为游离 HTMLCanvasElement。
 * @param {ImageBitmap} bitmap
 * @returns {Promise<Blob>}
 */
async function bitmapToPngBlob(bitmap) {
  let surface;
  if (typeof OffscreenCanvas !== 'undefined' && new OffscreenCanvas(1, 1).getContext('2d')) {
    surface = new OffscreenCanvas(bitmap.width, bitmap.height);
  } else {
    surface = document.createElement('canvas');
    surface.width = bitmap.width;
    surface.height = bitmap.height;
  }
  const ctx = /** @type {any} */ (surface.getContext('2d'));
  ctx.drawImage(bitmap, 0, 0);
  if (/** @type {any} */ (surface).convertToBlob) {
    return /** @type {any} */ (surface).convertToBlob({ type: 'image/png' });
  }
  return new Promise((resolve, reject) =>
    /** @type {HTMLCanvasElement} */ (surface).toBlob(
      (b) => (b ? resolve(b) : reject(new Error('canvas toBlob failed'))),
      'image/png',
    ),
  );
}

/**
 * 创建引擎实例（工厂函数；同一页面共享一个实例）。
 * @param {EngineConfig} [cfg]
 * @returns {BackgroundRemovalEngine}
 */
export function createEngine(cfg = {}) {
  const publicPath = cfg.publicPath ?? DEFAULT_PUBLIC_PATH;

  /** @type {Promise<any> | null} 单飞加载 Promise（并发共享同一次加载） */
  let loadPromise = null;
  /** @type {{ removeBackground: Function, preload: Function } | null} */
  let lib = null;

  /** fetch:* 键的字节进度账本：key → [cur, tot] */
  const fetchLedger = new Map();

  /**
   * @param {string} key
   * @param {number} cur
   * @param {number} tot
   * @param {EngineProgress | undefined} onProgress
   * @returns {void}
   */
  function handleProgress(key, cur, tot, onProgress) {
    if (!onProgress) return;
    if (typeof key === 'string' && key.startsWith('fetch:')) {
      fetchLedger.set(key, [cur, tot]);
      let sumCur = 0;
      let sumTot = 0;
      for (const [c, t] of fetchLedger.values()) {
        sumCur += c;
        sumTot += t;
      }
      if (sumTot > 0) onProgress('model', Math.min(100, (sumCur / sumTot) * 100));
    } else if (typeof key === 'string' && key.startsWith('compute:')) {
      // 推理阶段：步数计数，无字节数语义；百分比仅作参考，UI 侧按不确定态处理
      onProgress('infer', tot > 0 ? (cur / tot) * 100 : 0);
    }
  }

  return {
    isSupported() {
      return detectSupported();
    },

    /**
     * 幂等 + 单飞：并发调用共享同一次加载；失败后可重入（loadPromise 置空）。
     * 用 @imgly 的 preload()（内部 init：资源下载 + ONNX session 创建），
     * 模型未加载完成绝不开始推理（P0-1 AC1）。
     * @param {EngineProgress} [onProgress]
     * @returns {Promise<void>}
     */
    load(onProgress) {
      if (loadPromise) return loadPromise;
      fetchLedger.clear();
      loadPromise = (async () => {
        try {
          lib = await /** @type {any} */ (import(/* @vite-ignore */ IMGLY_MODULE_URL));
          await lib.preload({
            publicPath,
            device: cfg.device ?? 'cpu',
            progress: /** @param {string} k @param {number} c @param {number} t */
              (k, c, t) => handleProgress(k, c, t, onProgress),
          });
        } catch (err) {
          loadPromise = null; // 允许 [Retry] 重入（UI-DESIGN §4.4 模型下载失败路径）
          throw err;
        }
      })();
      return loadPromise;
    },

    /**
     * 推理：输入位图只读，返回全尺寸透明前景位图；调用方负责 close()（两侧都是）。
     * @param {ImageBitmap} input
     * @param {EngineProgress} [onProgress]
     * @returns {Promise<RemoveResult>}
     */
    async remove(input, onProgress) {
      if (!lib) await this.load(onProgress);
      // @imgly 1.7 的 imageSourceToImageData 不接受原始 ImageData（实测报
      // "undefined is not iterable"），也不接受 ImageBitmap；经 OffscreenCanvas
      // 转 PNG Blob 是其官方支持的输入路径（实测通过）。
      const blob = await bitmapToPngBlob(input);
      const out = await lib.removeBackground(blob, {
        publicPath,
        device: cfg.device ?? 'cpu',
        output: { format: 'image/png', quality: 1 },
        progress: /** @param {string} k @param {number} c @param {number} t */
          (k, c, t) => handleProgress(k, c, t, onProgress),
      });
      const bitmap = await createImageBitmap(out);
      return { bitmap, width: bitmap.width, height: bitmap.height };
    },

    /** 释放模块引用（不持有输入/输出位图引用，生命周期归调用方管，§3.2） */
    dispose() {
      lib = null;
      loadPromise = null;
      fetchLedger.clear();
    },
  };
}
