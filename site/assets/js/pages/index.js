/**
 * pages/index.js — 工具页控制器（SYSTEM-DESIGN §2.8）。
 *
 * 只做「组装与路由回调」：dropzone/progress/result 三控件 + engine/image/compositor。
 * HTML 不含任何内联脚本（CSP script-src 无 unsafe-inline）；业务规则全部下沉模块。
 *
 * 失败文案逐字落地 UI-DESIGN §4.4 表（数字动态替换，禁止 Oops/Something went wrong）。
 */

import { DropzoneController } from '../ui/dropzone.js';
import { createProgressUI } from '../ui/progress.js';
import { ResultView } from '../ui/result.js';
import { createEngine } from '../core/engine.js';
import { decode, ImageRejected, LIMITS, resultFilename } from '../core/image.js';

/* ---------- §4.4 失败文案（逐字，数字动态） ---------- */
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
  unsupported:
    "Your browser doesn't support WebAssembly. Update to the latest Chrome, Edge, Firefox, or Safari.",
});

/* ---------- §4.2 进度文案 ---------- */
const INFER_LARGE =
  'Removing background — larger image, this can take up to 30 seconds.';

/** P0-2 AC6：多文件提示 */
const MULTI_FILE_NOTICE =
  'Batch processing is coming soon — for now only the first image is processed.';

/** localStorage 偏好键（§3.6 存储透明表数据源） */
const BG_MODE_KEY = 'bgoff:bgMode';

/* ---------- localStorage 护栏（R8：隐私模式/禁存储 → 静默降级默认值） ---------- */
/** @param {'transparent' | 'white'} mode */
function saveBgMode(mode) {
  try {
    localStorage.setItem(BG_MODE_KEY, mode);
  } catch { /* 存储不可用：增强功能，静默 */ }
}
/** @returns {'transparent' | 'white'} */
function loadBgMode() {
  try {
    return localStorage.getItem(BG_MODE_KEY) === 'white' ? 'white' : 'transparent';
  } catch {
    return 'transparent';
  }
}

function $(/** @type {string} */ sel) {
  return /** @type {HTMLElement} */ (document.querySelector(sel));
}

function boot() {
  const dropzoneEl = $('#dropzone');
  const progressEl = $('[data-progress]');
  const resultEl = $('#result');

  const engine = createEngine({});
  const progress = createProgressUI(progressEl);
  const view = new ResultView(resultEl);
  view.restoreMode(loadBgMode());
  view.onDownload(handleDownload);

  const dropzone = new DropzoneController(dropzoneEl, {
    onFile: (file) => void run(file),
    onMultiFile: (files) => {
      void run(files[0], MULTI_FILE_NOTICE); // P0-2 AC6：取第一个 + 批量即将支持提示
    },
    onRetry: () => {
      const file = dropzone.lastFile;
      if (file) void run(file);
    },
  });

  /** @type {'idle' | 'load' | 'infer'} 当前处理阶段（错误分类依据） */
  let stage = 'idle';

  /**
   * @param {File} file
   * @param {string} [notice] 处理前的额外提示（如多文件提示），置于 reset 之后避免被清掉
   */
  async function run(file, notice) {
    stage = 'idle';
    progress.reset();
    if (notice) progress.setMessage(notice);
    view.reset();
    dropzone.setState('processing');
    try {
      /* 1. 校验 + 解码（>30MB / >8000px / 非 JPG·PNG·WebP 在此拒绝，P0-1 AC5） */
      const { bitmap, width, height } = await decode(file);
      const large = Math.max(width, height) > LIMITS.largeImageLongEdge;

      /* 2. 模型加载（首访 0–100% 进度；未加载完不推理，P0-1 AC1） */
      stage = 'load';
      progress.setPhase('model');
      progress.setPercent(0);
      await engine.load((phase, percent) => {
        if (phase === 'model') progress.setPercent(percent);
      });

      /* 3. 推理（不确定态进度；>2000px 预告长耗时，§4.2） */
      stage = 'infer';
      progress.setPhase('infer');
      progress.setPercent(null);
      if (large) progress.setMessage(INFER_LARGE);

      const result = await engine.remove(bitmap, (phase) => {
        if (phase === 'infer') progress.setPercent(null);
      });
      bitmap.close(); // 输入位图：remove 返回后立即释放（§3.2 生命周期纪律）

      /* 4. 结果态（§4.2 完成文案 + 焦点移至 Download，§5.2） */
      stage = 'idle';
      progress.setPhase('done');
      progress.setPercent(null);
      const doneText = `Done — ${result.width}\u00d7${result.height} px, processed on your device.`;
      progress.setMessage(doneText);
      await view.show(result.bitmap, doneText);
      view.focusDownload();
      dropzone.setState('result');

      /* 5. L3 显式预热：首次成功推理后通知 SW 预缓存模型（断网可用性的确定性时刻，§3.1） */
      warmupModels();
    } catch (err) {
      dropzone.setState('error', classifyError(err, stage));
    }
  }

  /**
   * §4.4 文案 + 附加动作映射。
   * @param {unknown} err
   * @param {'idle' | 'load' | 'infer'} failedStage
   * @returns {{ message: string, actions: 'retry' | 'try-another' | 'both' }}
   */
  function classifyError(err, failedStage) {
    if (err instanceof ImageRejected) {
      switch (err.reason) {
        case 'unsupported-format':
          return { message: COPY.format, actions: 'try-another' };
        case 'too-large-file':
          return { message: COPY.tooLargeFile(Number(err.payload.sizeMB ?? 30)), actions: 'try-another' };
        case 'too-large-pixels':
          return { message: COPY.tooLargePixels, actions: 'try-another' };
      }
    }
    if (failedStage === 'load') {
      // 模型下载失败 / 断网且无缓存（§4.4 后两行）
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { message: COPY.offline, actions: 'retry' };
      }
      return { message: COPY.modelDownload, actions: 'retry' };
    }
    // 推理失败 / 内存不足
    return { message: COPY.oom, actions: 'try-another' };
  }

  /** 下载：对象 URL + a[download] + 2s revoke（§3.2 Object URL 生命周期纪律） */
  let lastObjectUrl = '';
  function handleDownload(name, blob) {
    if (lastObjectUrl) URL.revokeObjectURL(lastObjectUrl);
    lastObjectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = lastObjectUrl;
    a.download = name || resultFilename(0, 0);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(lastObjectUrl);
      if (lastObjectUrl === a.href) lastObjectUrl = '';
    }, 2000);
  }

  /** SW L3 预热（引擎清单：@imgly 库 + ort 入口；权重由运行时缓存回填，§3.1） */
  let warmedUp = false;
  function warmupModels() {
    if (warmedUp || !('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
    warmedUp = true;
    navigator.serviceWorker.controller.postMessage({ type: 'PRECACHE_MODELS' });
  }

  /* boot：WASM 特征检测（P0-1 AC4：明确不支持提示，非静默失败） */
  if (!engine.isSupported()) {
    dropzone.setState('unsupported', { message: COPY.unsupported });
    return;
  }
  dropzone.setState('default');

  /* SW 注册：失败静默降级为 L1 HTTP 缓存（§3.1 降级链） */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* 静默降级 */ });
  }

  /* 「New image」：清空结果与 file input，回到 dropzone default（§4.3；bgMode 保持，P0-4 AC3） */
  const newBtn = /** @type {HTMLButtonElement} */ ($('#new-image'));
  newBtn.addEventListener('click', () => {
    view.reset();
    progress.reset();
    saveBgMode(view.getMode());
    dropzone.setState('default');
    dropzone.openPicker();
  });

  /* 背景模式偏好持久化（P0-4 AC3） */
  view.opts.onChange = (mode) => saveBgMode(mode);

  /* 页面卸载：释放结果位图与引擎引用（§3.2 谁申请谁释放） */
  window.addEventListener('pagehide', () => {
    view.reset();
    engine.dispose();
  });
}

boot();
