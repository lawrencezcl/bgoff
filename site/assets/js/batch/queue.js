/**
 * batch/queue.js — 批量串行队列（SYSTEM-DESIGN §2.6 / §3.3，ADR-6：并发=1）。
 *
 * 职责边界：queue 只管调度与状态；
 *  - 解码校验委托 core/image（>30MB / >8000px / 非 JPG·PNG·WebP 在此拒绝 → failed）；
 *  - 推理委托 core/engine（模型单飞加载，首张触发，后续共享）；
 *  - 导出委托 bg/compositor（透明抠图）+ core/image.toPngBlob；
 *  - ZIP 打包委托 batch/zip.js（fflate 流式，level 0 store）。
 *
 * 失败隔离（P1-1 AC2）：任何单张异常 → failed + §4.4 对应文案 → 继续下一张；
 * retry(id) 将该项重置 pending 入队尾，不影响其他项。
 *
 * 内存纪律（§3.3）：每张完成后立即 close() 输入/输出位图，只保留
 * {PNG blob, w, h}——Blob 由浏览器堆外管理；retainedBytes() 供页面护栏展示。
 */

import { decode, toPngBlob, makeCanvas, closeSurface } from '../core/image.js';
import { composite } from '../bg/compositor.js';

/** @typedef {'pending' | 'processing' | 'done' | 'failed'} ItemStatus */

/** @typedef {{ blob: Blob, width: number, height: number }} ItemResult PNG blob（离堆存储） */

/**
 * @typedef {Object} QueueItem
 * @property {string} id
 * @property {File} file
 * @property {string} name
 * @property {number} size
 * @property {ItemStatus} status
 * @property {number} progress 0–100（model 阶段为下载字节比例；infer 为不定态，见 phase）
 * @property {'idle' | 'model' | 'infer' | 'done' | 'failed'} phase 供 UI 区分不定态
 * @property {string} [error] §4.4 表文案
 * @property {ItemResult} [result]
 */

/** @typedef {{ maxItems?: number, concurrency?: 1, onItemChange?: (item: QueueItem) => void }} BatchQueueOptions */

/** §4.4 失败文案（与 pages 层同一张表；数字动态） */
const COPY = /** @type {const} */ ({
  format: 'We can read JPG, PNG and WebP only. Convert the file and try again.',
  tooLargeFile: (/** @type {number} */ mb) =>
    `That file is ${mb} MB — please use an image under 30 MB.`,
  tooLargePixels:
    'This image is too large for your browser to handle. Try a version under 4000 px wide.',
  modelDownload:
    "We couldn't download the AI model. Check your connection and try again.",
  offline:
    "You're offline and the AI model isn't cached yet. Reconnect once, and it will work offline forever after.",
  oom: 'Your device ran out of memory on this image. Try a smaller version.',
});

/**
 * @param {unknown} err
 * @param {'idle' | 'load' | 'infer'} failedStage
 * @returns {string}
 */
function classifyError(err, failedStage) {
  if (/** @type {any} */ (err)?.name === 'ImageRejected') {
    switch (/** @type {any} */ (err).reason) {
      case 'unsupported-format': return COPY.format;
      case 'too-large-file': return COPY.tooLargeFile(Number(/** @type {any} */ (err).payload?.sizeMB ?? 30));
      case 'too-large-pixels': return COPY.tooLargePixels;
    }
  }
  if (failedStage === 'load') {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return COPY.offline;
    return COPY.modelDownload;
  }
  return COPY.oom;
}

/** @param {FileList | File[] | null} files @returns {File[]} */
function toArray(files) {
  return files ? Array.from(files) : [];
}

/** @returns {string} uuid（crypto.randomUUID 不可用时退化时间戳+随机） */
function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `it-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class BatchQueue {
  /**
   * @param {{ load(p?: any): Promise<void>, remove(b: ImageBitmap, p?: any): Promise<any>, dispose(): void }} engine
   * @param {BatchQueueOptions} [opts]
   */
  constructor(engine, opts = {}) {
    this.engine = engine;
    /** 架构上锁死串行（ADR-6）：WASM 线性内存单实例 + 移动端内存压力 */
    this.maxItems = opts.maxItems ?? 20;
    this.concurrency = 1;
    this.onItemChange = opts.onItemChange ?? null;
    /** @type {QueueItem[]} FIFO（含 done/failed，供列表展示与 ZIP 汇总） */
    this.items = [];
    /** @type {boolean} 单 worker 循环运行标记 */
    this.running = false;
    /** @type {(c: HTMLCanvasElement | OffscreenCanvas) => void} 复用导出画布（batch 单画布，§3.2） */
    this.exportCanvas = null;
    /** @type {string} 失败阶段（错误分类依据） */
    this.failedStage = 'idle';
  }

  /**
   * 入队。超 maxItems 拒绝多余部分（P1-1 AC4），返回拒绝数供页面提示。
   * @param {FileList | File[]} files
   * @returns {{ accepted: File[], rejected: number }}
   */
  add(files) {
    const list = toArray(files);
    const capacity = Math.max(0, this.maxItems - this.items.length);
    const accepted = list.slice(0, capacity);
    for (const file of accepted) {
      /** @type {QueueItem} */
      const item = {
        id: uuid(),
        file,
        name: file.name || 'image',
        size: file.size,
        status: 'pending',
        progress: 0,
        phase: 'idle',
      };
      this.items.push(item);
      this.notify(item);
    }
    this.pump();
    return { accepted, rejected: list.length - accepted.length };
  }

  /**
   * 单张重试（P1-1 AC2）：failed → pending 入队尾，不影响其他项。
   * @param {string} id
   * @returns {void}
   */
  retry(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.status !== 'failed') return;
    item.status = 'pending';
    item.phase = 'idle';
    item.progress = 0;
    delete item.error;
    this.notify(item);
    this.pump();
  }

  /**
   * × 移除（processing 中不可移除——位图正在线上，移除语义留给完成后）。
   * @param {string} id
   */
  remove(id) {
    const idx = this.items.findIndex((i) => i.id === id);
    if (idx === -1) return;
    const item = this.items[idx];
    if (item.status === 'processing') return;
    // done 项只持 Blob（堆外）；位图已按 §3.3 即时释放，无需 close
    this.items.splice(idx, 1);
    this.notify(item);
  }

  /** 清空队列（页面「Clear」），放弃未打包 blob */
  clear() {
    if (this.running) return; // processing 中不可清（防撕位图）；UI 同步禁用
    this.items = [];
  }

  /**
   * 全部 done 项打 ZIP（P1-1 AC3）。文件名主干 + `-bgoff.png`，重名自动加序号。
   * @param {(fraction: number) => void} [onProgress]
   * @returns {Promise<Blob>}
   */
  async zipAll(onProgress) {
    return import('./zip.js').then(({ createZip }) => {
      const used = new Set();
      const entries = [];
      for (const item of this.items) {
        if (item.status !== 'done' || !item.result) continue;
        const stem = item.name.replace(/\.[^.]+$/, '') || 'image';
        let name = `${stem}-bgoff.png`;
        let n = 2;
        while (used.has(name.toLowerCase())) name = `${stem}-bgoff-${n++}.png`;
        used.add(name.toLowerCase());
        entries.push({ name, blob: item.result.blob });
      }
      return createZip(entries, onProgress);
    });
  }

  /** 内存护栏：Σ已保留 PNG blob 字节数（>150MB 由页面提示分批下载，§3.3） */
  retainedBytes() {
    return this.items.reduce((sum, i) => sum + (i.result ? i.result.blob.size : 0), 0);
  }

  /** 汇总计数（页面操作条展示） */
  counts() {
    const c = { pending: 0, processing: 0, done: 0, failed: 0 };
    for (const i of this.items) c[i.status] += 1;
    return c;
  }

  /** 页面卸载：清队列、丢引用、释放引擎（§3.3 pagehide 纪律） */
  dispose() {
    this.items = [];
    this.exportCanvas = null;
    this.engine.dispose();
  }

  /* ---------- internals ---------- */

  /** @param {QueueItem} item */
  notify(item) {
    if (this.onItemChange) this.onItemChange(item);
  }

  /** 单 worker 循环：pending FIFO 出队，串行处理（并发恒为 1，ADR-6） */
  pump() {
    if (this.running) return;
    const next = this.items.find((i) => i.status === 'pending');
    if (!next) return;
    this.running = true;
    this.processItem(next)
      .catch(() => { /* processItem 内部已分类落账，不外抛 */ })
      .finally(() => {
        this.running = false;
        this.pump();
      });
  }

  /** @param {QueueItem} item */
  async processItem(item) {
    /** @type {ImageBitmap | null} */
    let input = null;
    /** @type {ImageBitmap | null} */
    let fg = null;
    this.failedStage = 'idle';
    item.status = 'processing';
    item.phase = 'model';
    item.progress = 0;
    this.notify(item);

    try {
      /* 1. 校验 + 解码（先于一切模型成本；拒绝即 failed 并继续下一张） */
      const decoded = await decode(item.file);
      input = decoded.bitmap;

      /* 2. 模型加载（首张触发；单飞并发去重，进度归入该项） */
      this.failedStage = 'load';
      await this.engine.load((/** @type {string} */ phase, /** @type {number} */ percent) => {
        if (phase === 'model') {
          item.phase = 'model';
          item.progress = Math.min(99, percent);
          this.notify(item);
        }
      });

      /* 3. 推理（无字节数进度语义 → 不定态） */
      this.failedStage = 'infer';
      item.phase = 'infer';
      item.progress = 0;
      this.notify(item);
      const out = await this.engine.remove(input, (/** @type {string} */ phase) => {
        if (phase === 'infer' && item.phase !== 'infer') {
          item.phase = 'infer';
          this.notify(item);
        }
      });
      fg = out.bitmap;
      input.close();
      input = null;

      /* 4. 导出透明 PNG：复用单画布（composite 内部按需改尺寸），用完即弃引用 */
      this.failedStage = 'infer';
      const canvas = this.exportCanvas ?? makeCanvas(fg.width, fg.height);
      this.exportCanvas = canvas;
      composite(fg, 'transparent', canvas);
      const blob = await toPngBlob(canvas);

      /* 5. done：立即 close 位图，只保留 {blob, w, h}（§3.3 内存纪律） */
      const width = fg.width;
      const height = fg.height;
      fg.close();
      fg = null;
      item.status = 'done';
      item.phase = 'done';
      item.progress = 100;
      item.result = { blob, width, height };
      this.notify(item);
    } catch (err) {
      if (input) input.close();
      if (fg) fg.close();
      item.status = 'failed';
      item.phase = 'failed';
      item.progress = 0;
      item.error = classifyError(err, this.failedStage);
      this.notify(item);
    }
  }
}
