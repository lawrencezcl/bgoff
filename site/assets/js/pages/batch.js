/**
 * pages/batch.js — 批量页控制器（SYSTEM-DESIGN §2.6/§2.8，P1-1）。
 *
 * 只做「组装与路由回调」：dropzone（多选/拖拽/粘贴）→ batch/queue（并发=1 串行）
 * → 逐张进度列表 → 全部完成后 fflate ZIP 打包下载；失败单张跳过并标注（可单张重试）。
 * HTML 不含内联脚本（CSP script-src 无 unsafe-inline）。
 *
 * 复用 ui/dropzone（六态状态机）与 tool.css 视觉；队列专属样式见 batch.css。
 */

import { DropzoneController } from '../ui/dropzone.js';
import { BatchQueue } from '../batch/queue.js';
import { createEngine } from '../core/engine.js';
import { initInstallPrompt } from '../ui/install.js';

/* ---------- §4.4 文案（与 index/queue 同表） + 批量页专属文案 ---------- */
const COPY = /** @type {const} */ ({
  unsupported:
    "Your browser doesn't support WebAssembly. Update to the latest Chrome, Edge, Firefox, or Safari.",
  queued: 'Queued',
  modelLoad: (/** @type {number} */ p) => `Loading AI model — ${Math.round(p)}%`,
  infer: 'Removing background…',
  done: (/** @type {number} */ w, /** @type {number} */ h) => `✓ Done — ${w}×${h} px`,
  counts: (/** @type {number} */ done, /** @type {number} */ total, /** @type {number} */ failed) =>
    `${done} of ${total} processed${failed > 0 ? ` · ${failed} failed` : ''}`,
  zipReady: 'All done — download your images as a ZIP.',
  zipping: (/** @type {number} */ p) => `Zipping… ${Math.round(p * 100)}%`,
  overLimit: (/** @type {number} */ n) =>
    `Batch is limited to 20 images — ${n} file${n > 1 ? 's' : ''} not added.`,
  retainedWarn: (/** @type {number} */ mb) =>
    `Large batch — about ${mb} MB retained in memory. Consider downloading the ZIP in parts.`,
});

/** 内存护栏阈值（§3.3）：超过只提示分批下载，不阻断 */
const RETAINED_WARN_BYTES = 150 * 2 ** 20;

function $(/** @type {string} */ sel) {
  return /** @type {HTMLElement} */ (document.querySelector(sel));
}

/** @param {number} bytes @returns {string} 人类可读体积 */
function formatBytes(bytes) {
  if (bytes < 2 ** 20) return `${Math.max(1, Math.round(bytes / 2 ** 10))} KB`;
  return `${(bytes / 2 ** 20).toFixed(1)} MB`;
}

/** 队列行 DOM 引用集 */
class QueueListView {
  constructor(root) {
    this.root = root;
    /** @type {Map<string, { li: HTMLLIElement, fill: HTMLElement, bar: HTMLElement, barWrap: HTMLElement, status: HTMLElement, retry: HTMLButtonElement, remove: HTMLButtonElement, meta: HTMLElement }>} */
    this.rows = new Map();
  }

  /**
   * @param {import('../batch/queue.js').QueueItem} item
   * @returns {void}
   */
  ensureRow(item) {
    if (this.rows.has(item.id)) return;
    const li = document.createElement('li');
    li.className = 'queue-item';
    li.setAttribute('data-state', item.status);

    const main = document.createElement('div');
    main.className = 'qi-main';
    const name = document.createElement('p');
    name.className = 'qi-name';
    name.textContent = item.name;
    const meta = document.createElement('p');
    meta.className = 'qi-meta';
    meta.textContent = formatBytes(item.size);
    main.append(name, meta);

    const progressCol = document.createElement('div');
    progressCol.className = 'qi-progress';
    const barWrap = document.createElement('div');
    barWrap.className = 'progressbar';
    barWrap.setAttribute('role', 'progressbar');
    barWrap.setAttribute('aria-label', `Progress for ${item.name}`);
    barWrap.setAttribute('aria-valuemin', '0');
    barWrap.setAttribute('aria-valuemax', '100');
    barWrap.setAttribute('aria-valuenow', '0');
    barWrap.hidden = true;
    const fill = document.createElement('div');
    fill.className = 'progressbar-fill';
    barWrap.appendChild(fill);
    const status = document.createElement('p');
    status.className = 'qi-status';
    status.setAttribute('role', 'status');
    progressCol.append(barWrap, status);

    const actions = document.createElement('div');
    actions.className = 'qi-actions';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-ghost qi-retry';
    retry.textContent = 'Retry';
    retry.hidden = true;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-ghost qi-remove';
    remove.setAttribute('aria-label', `Remove ${item.name}`);
    remove.textContent = '✕';
    actions.append(retry, remove);

    li.append(main, progressCol, actions);
    this.root.appendChild(li);
    this.rows.set(item.id, { li, fill, bar: barWrap, barWrap, status, retry, remove, meta });
  }

  /**
   * @param {import('../batch/queue.js').QueueItem} item
   * @param {(status: string, text: string, percent: number | null) => void} render
   */
  update(item, render) {
    this.ensureRow(item);
    const row = /** @type {any} */ (this.rows.get(item.id));
    const [status, text, percent] = ['' + item.status, render(item), null];
    row.li.setAttribute('data-state', item.status);
    row.status.textContent = text;
    if (item.status === 'processing' && item.phase === 'model') {
      row.barWrap.hidden = false;
      row.fill.style.width = `${item.progress}%`;
      row.bar.setAttribute('aria-valuenow', String(Math.round(item.progress)));
    } else if (item.status === 'processing' && item.phase === 'infer') {
      row.barWrap.hidden = false; // 不定态：进度条动画占位，aria-valuenow 停留
      row.fill.style.width = '100%';
      row.bar.setAttribute('aria-valuenow', '0');
    } else {
      row.barWrap.hidden = true;
    }
    row.retry.hidden = item.status !== 'failed';
    row.remove.hidden = item.status === 'processing';
    return status;
  }
}

function boot() {
  const dropzoneEl = $('#dropzone');
  const queueEl = /** @type {HTMLElement} */ ($('[data-queue]'));
  const barEl = $('[data-batch-bar]');
  const countsEl = $('[data-batch-counts]');
  const zipBtn = /** @type {HTMLButtonElement} */ ($('[data-batch-zip]'));
  const clearBtn = /** @type {HTMLButtonElement} */ ($('[data-batch-clear]'));
  const noteEl = $('[data-batch-note]');

  const engine = createEngine({});
  const view = new QueueListView(/** @type {HTMLElement} */ (queueEl));

  const queue = new BatchQueue(engine, {
    maxItems: 20,
    concurrency: 1, // ADR-6：架构锁死串行
    onItemChange: (item) => {
      view.update(item, renderItemText);
      queueItemHandlers(item);
      if (item.status === 'done') warmupModels(); // 首张成功后 SW L3 预热（§3.1）
      refreshBar();
    },
  });

  const dropzone = new DropzoneController(dropzoneEl, {
    onFile: (file) => enqueue([file]),
    onMultiFile: (files) => enqueue(files), // P1：批量页接全部多选/拖拽文件
    onRetry: () => { /* 批量页错误在每行内处理，无整页 Retry */ },
  });

  /** @type {boolean} 首次成功后 SW 预热只发一次 */
  let warmedUp = false;
  /** @type {string} 当前注意提示（超限/内存护栏），状态行不清空 */
  let note = '';

  function enqueue(files) {
    const { rejected } = queue.add(files);
    note = rejected > 0 ? COPY.overLimit(rejected) : '';
    noteEl.textContent = note;
    refreshBar();
  }

  /** @param {import('../batch/queue.js').QueueItem} item */
  function renderItemText(item) {
    switch (item.status) {
      case 'pending': return COPY.queued;
      case 'processing':
        return item.phase === 'model' ? COPY.modelLoad(item.progress) : COPY.infer;
      case 'done':
        return COPY.done(item.result?.width ?? 0, item.result?.height ?? 0);
      case 'failed': return item.error || COPY.infer;
      default: return '';
    }
  }

  /** 行内 Retry / Remove 委托（每行首次创建时绑定一次） */
  function queueItemHandlers(item) {
    const row = /** @type {any} */ (view.rows.get(item.id));
    if (!row || row.bound) return;
    row.bound = true;
    row.retry.addEventListener('click', () => queue.retry(item.id));
    row.remove.addEventListener('click', () => {
      queue.remove(item.id);
      row.li.remove();
      view.rows.delete(item.id);
      refreshBar();
      if (queue.items.length === 0) {
        queueEl.hidden = true;
        barEl.hidden = true;
        noteEl.textContent = '';
        note = '';
      }
    });
  }

  function refreshBar() {
    const total = queue.items.length;
    if (total === 0) {
      barEl.hidden = true;
      queueEl.hidden = true;
      zipBtn.disabled = true;
      return;
    }
    const c = queue.counts();
    barEl.hidden = false;
    queueEl.hidden = false;
    countsEl.textContent = COPY.counts(c.done, total, c.failed);

    const mb = queue.retainedBytes();
    const warn = mb > RETAINED_WARN_BYTES
      ? ' ' + COPY.retainedWarn(Math.round(mb / 2 ** 20))
      : '';
    const isBusy = queue.running || c.pending > 0;
    const isZipping = zipBtn.getAttribute('data-zipping') === '1';
    zipBtn.disabled = c.done === 0 || isZipping;
    if (!isZipping) zipBtn.textContent = `⬇ Download ZIP (${c.done})`; // zipping 中由进度回调接管文案
    // 注意行：超限提示 > 内存护栏 > 完成提示
    const base = note || (warn ? warn.trim() : '');
    noteEl.textContent = (!isBusy && c.done > 0 && c.failed === 0 && !base)
      ? COPY.zipReady
      : base;
  }

  /* ZIP 打包下载（P1-1 AC3）：流式 level 0 store → bgoff-batch-{YYYYMMDD}.zip */
  let lastObjectUrl = '';
  zipBtn.addEventListener('click', async () => {
    if (zipBtn.disabled) return;
    zipBtn.setAttribute('data-zipping', '1');
    zipBtn.disabled = true;
    try {
      const blob = await queue.zipAll((fraction) => {
        zipBtn.textContent = COPY.zipping(fraction);
      });
      const { batchZipName } = await import('../batch/zip.js');
      if (lastObjectUrl) URL.revokeObjectURL(lastObjectUrl);
      lastObjectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = lastObjectUrl;
      a.download = batchZipName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(lastObjectUrl);
        if (lastObjectUrl === a.href) lastObjectUrl = '';
      }, 2000);
      noteEl.textContent = COPY.zipReady;
    } catch {
      noteEl.textContent = "We couldn't package the ZIP. Try downloading again.";
    } finally {
      zipBtn.removeAttribute('data-zipping');
      refreshBar();
    }
  });

  /* Clear all：清队列（processing 中不可清，§3.3） */
  clearBtn.addEventListener('click', () => {
    if (queue.running) return;
    queue.clear();
    view.rows.clear();
    queueEl.textContent = '';
    queueEl.hidden = true;
    barEl.hidden = true;
    noteEl.textContent = '';
    note = '';
  });

  /* 首张成功后 SW L3 预热模型（§3.1，与 index 页同协议；声明提升，构造回调内可引用） */
  function warmupModels() {
    if (warmedUp || !('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
    warmedUp = true;
    navigator.serviceWorker.controller.postMessage({ type: 'PRECACHE_MODELS' });
  }

  /* boot：WASM 特征检测（P0-1 AC4） */
  if (!engine.isSupported()) {
    dropzone.setState('unsupported', { message: COPY.unsupported });
    return;
  }
  dropzone.setState('default');

  /* SW 注册：失败静默降级为 L1 HTTP 缓存（§3.1） */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* 静默降级 */ });
  }

  initInstallPrompt();

  /* 页面卸载：close 位图、清队列、释放引擎（§3.3 pagehide 纪律） */
  window.addEventListener('pagehide', () => queue.dispose());
}

boot();
