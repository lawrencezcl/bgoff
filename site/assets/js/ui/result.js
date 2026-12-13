/**
 * ui/result.js — 结果区：预览 canvas（棋盘底）/ 下载 / 背景切换按钮组
 * （SYSTEM-DESIGN §2.4 / UI-DESIGN §2.7、§4.3、§4.5、§5.3）。
 *
 * 结构约定（index.html）：
 *   <div id="result" class="result" hidden>
 *     <div class="canvas-wrap" role="img" aria-label="Result preview: …" data-result-wrap>
 *       <canvas data-result-canvas></canvas>
 *     </div>
 *     <p class="result-status" data-result-status></p>
 *     <div class="result-actions">
 *       <button … data-result-download>⬇ Download Full-Size PNG</button>
 *       <div role="group" aria-label="Background">
 *         <button … data-bg-transparent aria-pressed>Transparent</button>
 *         <button … data-bg-white aria-pressed>White BG</button>
 *       </div>
 *       <button … data-result-new>New image</button>
 *     </div>
 *   </div>
 *
 * 内存契约（§3.2）：本视图拥有 前景/预览 两个 ImageBitmap，在 reset() 或替换新图时
 * close()；导出画布在 toBlob resolve 后由本视图丢弃引用。
 */

import { composite } from '../bg/compositor.js';
import { makePreview, toPngBlob, resultFilename, closeSurface } from '../core/image.js';

/** @typedef {'transparent' | 'white'} SimpleBgMode M0 模式；P1 扩展见 bg/compositor.js */

/** @typedef {{ onChange?: (mode: SimpleBgMode) => void }} ResultViewOpts */

export class ResultView {
  /** @param {HTMLElement} root @param {ResultViewOpts} [opts] */
  constructor(root, opts = {}) {
    this.root = root;
    this.opts = opts;
    this.wrap = /** @type {HTMLElement} */ (root.querySelector('[data-result-wrap]'));
    this.canvas = /** @type {HTMLCanvasElement} */ (root.querySelector('[data-result-canvas]'));
    this.statusEl = /** @type {HTMLElement} */ (root.querySelector('[data-result-status]'));
    this.downloadBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-result-download]'));
    this.transparentBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-bg-transparent]'));
    this.whiteBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-bg-white]'));

    /** @type {ImageBitmap | null} 全尺寸透明前景（引擎输出） */
    this.fg = null;
    /** @type {ImageBitmap | null} 预览位图（长边 ≤1400，仅显示用） */
    this.preview = null;
    /** @type {SimpleBgMode} */
    this.mode = 'transparent';
    /** @type {string} 下载按钮默认文案（✓ Saved 反馈后还原） */
    this.downloadLabel = this.downloadBtn.textContent || '⬇ Download Full-Size PNG';
    /** @type {number | null} */
    this.savedTimer = null;
    /** @type {((name: string, blob: Blob) => void) | null} 下载回调（页面控制器注入） */
    this.downloadCb = null;

    this.onDownloadClick = async () => {
      if (!this.fg) return;
      this.downloadBtn.disabled = true;
      try {
        // 全尺寸导出：composite 只做 fillRect + drawImage，零推理零网络（P0-4 AC1）
        const surface = composite(this.fg, this.mode);
        const blob = await toPngBlob(surface);
        const name = resultFilename(this.fg.width, this.fg.height);
        this.downloadCb?.(name, blob);
        this.flashSaved();
      } finally {
        this.downloadBtn.disabled = false;
      }
    };
    this.downloadBtn.addEventListener('click', () => void this.onDownloadClick());
    this.transparentBtn.addEventListener('click', () => this.setMode('transparent'));
    this.whiteBtn.addEventListener('click', () => this.setMode('white'));
  }

  /**
   * 展示结果：预填 aspect-ratio 占位（CLS=0），预览 canvas 长边 ≤1400px。
   * @param {ImageBitmap} fg 全尺寸透明前景（所有权移交本视图）
   * @param {string} statusText 成功文案（§4.2 完成文案，显示在操作行上方）
   */
  async show(fg, statusText) {
    this.disposeBitmaps();
    this.fg = fg;
    this.preview = await makePreview(fg);
    this.statusEl.textContent = statusText;
    this.root.hidden = false;
    this.root.setAttribute('data-state', 'result');
    // CLS=0 占位：容器比例先于位图绘制确定（§2.7）
    this.wrap.style.aspectRatio = `${fg.width} / ${fg.height}`;
    this.redrawPreview();
    this.canvas.width = this.preview.width;
    this.canvas.height = this.preview.height;
  }

  /**
   * 仅重绘（bg/compositor），不重推理；300ms 淡入（P0-4 AC1 / §4.5）。
   * @param {SimpleBgMode} mode
   */
  setMode(mode) {
    if (this.mode === mode && this.canvas.width > 0) return;
    this.mode = mode;
    this.syncPressedState();
    this.redrawPreview();
    if (this.opts.onChange) this.opts.onChange(mode);
  }

  /** @param {SimpleBgMode} mode 初始/恢复上次选择（localStorage），不触发 onChange */
  restoreMode(mode) {
    this.mode = mode === 'white' ? 'white' : 'transparent';
    this.syncPressedState();
    if (this.canvas.width > 0) this.redrawPreview();
  }

  /** 当前模式（供页面持久化 localStorage「bgoff:bgMode」） */
  getMode() {
    return this.mode;
  }

  /** UI §5.2：结果出现时焦点移至 Download 按钮 */
  focusDownload() {
    this.downloadBtn.focus();
  }

  /**
   * 注册下载回调（由页面控制器执行对象 URL + a[download] + revoke）。
   * @param {(name: string, blob: Blob) => void} cb
   */
  onDownload(cb) {
    this.downloadCb = cb;
  }

  /** 「New image」：清空结果，回到 dropzone default（资源一并释放，§3.2） */
  reset() {
    this.disposeBitmaps();
    this.root.hidden = true;
    this.statusEl.textContent = '';
    this.canvas.width = 0;
    this.canvas.height = 0;
    this.restoreDownloadLabel();
  }

  /* ---------- internals ---------- */

  redrawPreview() {
    if (!this.preview) return;
    if (this.canvas.width !== this.preview.width) {
      this.canvas.width = this.preview.width;
      this.canvas.height = this.preview.height;
    }
    composite(this.preview, this.mode, this.canvas);
    // 300ms 淡入：不闪白，仅透明度过渡（§4.5）
    this.wrap.classList.remove('is-fading');
    void /** @type {any} */ (this.wrap).offsetWidth; // 重启动画
    this.wrap.classList.add('is-fading');
  }

  syncPressedState() {
    this.transparentBtn.setAttribute('aria-pressed', this.mode === 'transparent' ? 'true' : 'false');
    this.whiteBtn.setAttribute('aria-pressed', this.mode === 'white' ? 'true' : 'false');
  }

  /** ✓ Saved 800ms 反馈（§4.5，无庆祝动效） */
  flashSaved() {
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.downloadBtn.textContent = '✓ Saved';
    this.savedTimer = setTimeout(() => this.restoreDownloadLabel(), 800);
  }

  restoreDownloadLabel() {
    if (this.savedTimer) {
      clearTimeout(this.savedTimer);
      this.savedTimer = null;
    }
    this.downloadBtn.textContent = this.downloadLabel;
  }

  disposeBitmaps() {
    if (this.fg) closeSurface(this.fg);
    if (this.preview && this.preview !== this.fg) closeSurface(this.preview);
    this.fg = null;
    this.preview = null;
  }
}
