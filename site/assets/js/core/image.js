/**
 * core/image.js — 图片格式嗅探、上限校验、解码、预览降采样、PNG 导出、下载命名。
 *
 * 职责边界（docs/SYSTEM-DESIGN.md §2.3）：
 *  - 格式嗅探用 magic bytes，不信扩展名/MIME（P0-2 AC5）；
 *  - 上限校验先于一切解码成本（P0-1 AC5）：文件 >30MB、像素长边 >8000px 直接拒绝；
 *  - "宁失败不缩水"（ADR-7）：超限走显式错误路径，绝不静默降采样。
 *
 * 本模块不 import 任何其他模块（core 层可脱离 DOM 在 Node 单测）。
 */

/** @typedef {'jpeg' | 'png' | 'webp'} SniffedType */

/** @typedef {'unsupported-format' | 'too-large-file' | 'too-large-pixels'} RejectReason */

/** @typedef {ImageBitmap | HTMLCanvasElement | OffscreenCanvas} Surface */

/** 全站统一上限（PRD P0-1 AC5 / SYSTEM-DESIGN §2.3） */
export const LIMITS = /** @type {const} */ ({
  /** 文件大小上限：30 MB */
  maxFileBytes: 30 * 2 ** 20,
  /** 解码后长边上限（px） */
  maxLongEdge: 8000,
  /** 预览 canvas 长边上限（iOS Safari 内存护栏，SYSTEM-DESIGN §3.2） */
  previewLongEdge: 1400,
  /** >2000px 时状态文案预告长耗时（UI-DESIGN §4.2） */
  largeImageLongEdge: 2000,
});

/** 校验失败异常：携带机器可读 reason，文案由 UI 层按 §4.4 表生成 */
export class ImageRejected extends Error {
  /**
   * @param {RejectReason} reason
   * @param {{ [key: string]: number | string }} [payload] 文案插值数据（如 sizeMB）
   */
  constructor(reason, payload) {
    super(`image rejected: ${reason}`);
    this.name = 'ImageRejected';
    this.reason = reason;
    this.payload = payload ?? {};
  }
}

/**
 * magic bytes 嗅探：JPEG(FF D8 FF) / PNG(89 50 4E 47…) / WebP(RIFF…WEBP)；其余返回 null。
 * 不信任扩展名与 MIME（P0-2 AC5）。
 * @param {Blob} file
 * @returns {Promise<SniffedType | null>}
 */
export async function sniffType(file) {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (head.length < 12) {
    // 极小文件：按可用字节尽量嗅探
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
    if (head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
    return null;
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
  if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return 'webp';
  return null;
}

/**
 * 校验 + 解码。顺序：sniff → 文件大小 → createImageBitmap → 像素上限。
 * 任何一步违反即 throw ImageRejected，绝不进入推理流程（P0-1 AC5）。
 * @param {Blob} file
 * @returns {Promise<{ bitmap: ImageBitmap, width: number, height: number }>}
 */
export async function decode(file) {
  const type = await sniffType(file);
  if (!type) throw new ImageRejected('unsupported-format');

  if (file.size > LIMITS.maxFileBytes) {
    const mb = Math.max(1, Math.round(file.size / 2 ** 20));
    throw new ImageRejected('too-large-file', { sizeMB: mb });
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (err) {
    // 解码失败 ≈ 损坏文件或浏览器无法解码的变体 → 按格式不支持路径给出建议
    throw new ImageRejected('unsupported-format');
  }

  const longEdge = Math.max(bitmap.width, bitmap.height);
  if (longEdge > LIMITS.maxLongEdge) {
    bitmap.close();
    throw new ImageRejected('too-large-pixels', { longEdge });
  }
  return { bitmap, width: bitmap.width, height: bitmap.height };
}

/**
 * 预览表面：长边压到 previewLongEdge（默认 1400，仅显示用，导出不用它）。
 * 返回可绘制表面（ImageBitmap 或游离 canvas——后者用于不支持 createImageBitmap
 * resize 的旧浏览器）；调用方负责在 reset 时 close/释放。
 * @param {ImageBitmap | Surface} source
 * @param {number} [longEdge=LIMITS.previewLongEdge]
 * @returns {Promise<Surface>}
 */
export async function makePreview(source, longEdge = LIMITS.previewLongEdge) {
  const sw = source.width;
  const sh = source.height;
  const scale = Math.min(1, longEdge / Math.max(sw, sh));
  const tw = Math.max(1, Math.round(sw * scale));
  const th = Math.max(1, Math.round(sh * scale));
  if (scale === 1 && typeof createImageBitmap === 'function' && source instanceof ImageBitmap) {
    return source; // 无需缩放，直接复用
  }
  const canvas = makeCanvas(tw, th);
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.drawImage(/** @type {any} */ (source), 0, 0, tw, th);
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(canvas);
    } catch { /* 旧浏览器：直接用 canvas 当表面 */ }
  }
  return canvas;
}

/**
 * 全尺寸 PNG 导出。surface 由 bg/compositor 产出；调用方用完立即回收 surface。
 * @param {Surface} surface
 * @returns {Promise<Blob>}
 */
export async function toPngBlob(surface) {
  if (typeof OffscreenCanvas !== 'undefined' && surface instanceof OffscreenCanvas) {
    return surface.convertToBlob({ type: 'image/png' });
  }
  return new Promise((resolve, reject) => {
    /** @type {HTMLCanvasElement} */ (surface).toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))),
      'image/png'
    );
  });
}

/**
 * 下载命名（P0-3 AC3）：`bgoff-cutout-{宽}x{高}.png`
 * @param {number} w
 * @param {number} h
 * @returns {string}
 */
export function resultFilename(w, h) {
  return `bgoff-cutout-${w}x${h}.png`;
}

/**
 * 游离画布：优先 OffscreenCanvas，退化游离 HTMLCanvasElement（不插入 DOM，行为等价；
 * SYSTEM-DESIGN §3.2 Safari 15 特判）。
 * @param {number} w
 * @param {number} h
 * @returns {HTMLCanvasElement | OffscreenCanvas}
 */
export function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * 释放表面位图资源（ImageBitmap 才有 close；canvas 交给 GC）。
 * @param {any} surface
 * @returns {void}
 */
export function closeSurface(surface) {
  if (surface && typeof /** @type {ImageBitmap} */ (surface).close === 'function') {
    /** @type {ImageBitmap} */ (surface).close();
  }
}
