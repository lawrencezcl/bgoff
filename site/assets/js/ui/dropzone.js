/**
 * ui/dropzone.js — 上传区状态机（SYSTEM-DESIGN §2.4 / UI-DESIGN §2.5、§4.1、§5.3）。
 *
 * 状态机（实现与测试共同依据，转移表）：
 *   boot ── engine.isSupported() === false ──▶ unsupported（终态）
 *   default ⇄ hover（pointerenter/leave，纯 CSS 呈现，内部仅记录）
 *   {default,hover} ──window dragover──▶ dragover（全页蒙层仅在未悬停 dropzone 时出现）
 *   dragover ──dragleave──▶ 原状态
 *   dragover ──drop──▶ onFile → processing
 *   default ──click / Enter / Space──▶ 文件选择器 ──change──▶ onFile
 *   {default,hover,result,error} ──paste(Ctrl/Cmd+V)──▶ onFile
 *   processing ──成功──▶ result    processing ──失败──▶ error
 *   error ──[Retry]──▶ processing  result/error ──[New image]──▶ default
 *
 * window 级 dragover/drop 永远 preventDefault（防浏览器直接打开图片，P0-2 AC3）。
 *
 * 结构约定（index.html）：
 *   <div id="dropzone" class="dropzone" role="button" tabindex="0" aria-label="…">
 *     <p class="dz-main"><span class="dz-main-default">…</span><span class="dz-main-drop">…</span></p>
 *     <p class="dz-sub">…</p>
 *     <div class="dz-error" role="alert" tabindex="-1" hidden data-dz-error>…</div>
 *     <input type="file" accept="image/*" hidden>
 *   </div>
 */

/** @typedef {'default' | 'hover' | 'dragover' | 'processing' | 'result' | 'error' | 'unsupported'} DropzoneState */

/** @typedef {{ message?: string, actions?: 'retry' | 'try-another' | 'both' }} StateDetail */

/** @typedef {{ onFile(file: File): void, onMultiFile(files: File[]): void, onRetry(): void }} DropzoneCallbacks */

/** 允许接受新文件（拖放/粘贴/点击）的状态集合 */
const RECEPTIVE_STATES = /** @type {const} */ (['default', 'hover', 'result', 'error']);

/** @returns {boolean} 该 drag 事件是否携带文件 */
function hasFiles(/** @type {DragEvent} */ e) {
  return Boolean(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files'));
}

/** @param {FileList | null} files @returns {File[]} */
function toArray(files) {
  return files ? Array.from(files) : [];
}

export class DropzoneController {
  /**
   * @param {HTMLElement} root dropzone 根元素
   * @param {DropzoneCallbacks} cb
   */
  constructor(root, cb) {
    this.root = root;
    this.cb = cb;
    /** @type {DropzoneState} */
    this.state = 'default';
    /** @type {DropzoneState} dragover 结束后应恢复的状态 */
    this.preDragState = 'default';
    /** @type {number} window 级 dragenter/dragleave 配对计数 */
    this.dragDepth = 0;
    /** @type {File | null} 最近一次接受的文件（供 [Retry] 重跑） */
    this.lastFile = null;

    this.input = /** @type {HTMLInputElement} */ (root.querySelector('input[type="file"]'));
    this.errorBox = /** @type {HTMLElement} */ (root.querySelector('[data-dz-error]'));
    this.errorMsg = /** @type {HTMLElement} */ (root.querySelector('[data-dz-error-msg]'));
    this.retryBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-dz-retry]'));
    this.tryBtn = /** @type {HTMLButtonElement} */ (root.querySelector('[data-dz-try]'));

    // 全页拖拽蒙层（§2.5：全窗口拖拽时居中提示）
    this.overlay = document.createElement('div');
    this.overlay.className = 'dz-overlay';
    this.overlay.setAttribute('aria-hidden', 'true');
    const overlayText = document.createElement('p');
    overlayText.textContent = 'Drop anywhere to start';
    this.overlay.appendChild(overlayText);
    document.body.appendChild(this.overlay);

    this.onRootClick = () => this.openPicker();
    this.onRootKeyDown = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        this.openPicker();
      }
    };
    this.onPointerEnter = () => {
      if (this.state === 'default') this.state = 'hover';
    };
    this.onPointerLeave = () => {
      if (this.state === 'hover') this.state = 'default';
    };
    this.onInputChange = () => {
      const files = toArray(this.input.files);
      this.input.value = ''; // 允许再次选择同一文件
      this.route(files);
    };
    this.onRetryClick = () => this.cb.onRetry();
    this.onTryClick = () => {
      this.setState('default');
      this.openPicker();
    };

    this.onWindowDragOver = (/** @type {DragEvent} */ e) => {
      // 永远 preventDefault：浏览器不得自行打开图片（P0-2 AC3）
      e.preventDefault();
      if (!hasFiles(e) || !this.isReceptive()) return;
      const overRoot = e.target instanceof Node && this.root.contains(e.target);
      this.overlay.classList.toggle('is-visible', !overRoot);
      if (this.state !== 'dragover') {
        this.preDragState = this.state === 'hover' ? 'default' : this.state;
        this.setState('dragover');
      }
    };
    this.onWindowDragEnter = (/** @type {DragEvent} */ e) => {
      if (hasFiles(e)) this.dragDepth += 1;
    };
    this.onWindowDragLeave = (/** @type {DragEvent} */ e) => {
      if (!hasFiles(e)) return;
      this.dragDepth -= 1;
      if (this.dragDepth <= 0 && this.state === 'dragover') {
        this.dragDepth = 0;
        this.overlay.classList.remove('is-visible');
        this.setState(this.preDragState);
      }
    };
    this.onWindowDrop = (/** @type {DragEvent} */ e) => {
      // 永远 preventDefault（P0-2 AC3）
      e.preventDefault();
      this.dragDepth = 0;
      this.overlay.classList.remove('is-visible');
      if (!this.isReceptive()) return;
      const files = toArray(e.dataTransfer?.files ?? null);
      const restoreTo = this.state === 'dragover' ? this.preDragState : this.state;
      this.setState(restoreTo);
      this.route(files);
    };
    this.onWindowPaste = (/** @type {ClipboardEvent} */ e) => {
      if (!this.isReceptive()) return;
      const files = toArray(e.clipboardData?.files ?? null);
      if (files.length > 0) {
        e.preventDefault();
        this.route(files);
      }
    };

    root.addEventListener('click', this.onRootClick);
    root.addEventListener('keydown', this.onRootKeyDown);
    root.addEventListener('pointerenter', this.onPointerEnter);
    root.addEventListener('pointerleave', this.onPointerLeave);
    this.input.addEventListener('change', this.onInputChange);
    this.retryBtn.addEventListener('click', this.onRetryClick);
    this.tryBtn.addEventListener('click', this.onTryClick);
    window.addEventListener('dragover', this.onWindowDragOver);
    window.addEventListener('dragenter', this.onWindowDragEnter);
    window.addEventListener('dragleave', this.onWindowDragLeave);
    window.addEventListener('drop', this.onWindowDrop);
    window.addEventListener('paste', this.onWindowPaste);
  }

  /** 当前是否处于可接受文件的状态（processing/unsupported 拒绝新输入） */
  isReceptive() {
    return RECEPTIVE_STATES.includes(/** @type {any} */ (this.state));
  }

  /** 打开文件选择器（P0-2 AC1：accept 限定 image/*，由 HTML 声明） */
  openPicker() {
    if (this.state === 'unsupported' || this.state === 'processing' || this.state === 'result') return;
    this.input.click();
  }

  /**
   * 文件路由：多文件走 onMultiFile（P0 取第一个 + 批量提示），单文件走 onFile。
   * @param {File[]} files
   * @returns {void}
   */
  route(files) {
    if (files.length === 0) return;
    this.lastFile = files[0]; // 单/多文件均记录首个，供 [Retry] 语义一致
    if (files.length > 1) {
      this.cb.onMultiFile(files);
      return;
    }
    this.cb.onFile(files[0]);
  }

  /**
   * 状态切换 + DOM/ARIA 呈现（§2.5 状态视觉 / §5.2 焦点 / §5.3 ARIA）。
   * @param {DropzoneState} s
   * @param {StateDetail} [detail]
   * @returns {void}
   */
  setState(s, detail = {}) {
    this.state = s;
    this.root.setAttribute('data-state', s);

    const isErrorLike = s === 'error' || s === 'unsupported';
    this.root.setAttribute('aria-disabled', s === 'unsupported' || s === 'processing' ? 'true' : 'false');
    this.root.tabIndex = isErrorLike || s === 'processing' ? -1 : 0;
    this.input.disabled = s === 'unsupported';

    if (isErrorLike) {
      this.errorBox.hidden = false;
      if (detail.message) this.errorMsg.textContent = detail.message;
      const showRetry = s === 'error' && (detail.actions === 'retry' || detail.actions === 'both');
      const showTry = s === 'error' && (detail.actions === 'try-another' || detail.actions === 'both');
      this.retryBtn.hidden = !showRetry;
      this.tryBtn.hidden = !showTry;
      if (s === 'error') this.errorBox.focus(); // §5.2：错误出现时焦点移至错误容器
    } else {
      this.errorBox.hidden = true;
    }
  }

  /** 释放监听与蒙层（单页应用场景下的清理契约） */
  destroy() {
    this.root.removeEventListener('click', this.onRootClick);
    this.root.removeEventListener('keydown', this.onRootKeyDown);
    this.root.removeEventListener('pointerenter', this.onPointerEnter);
    this.root.removeEventListener('pointerleave', this.onPointerLeave);
    this.input.removeEventListener('change', this.onInputChange);
    this.retryBtn.removeEventListener('click', this.onRetryClick);
    this.tryBtn.removeEventListener('click', this.onTryClick);
    window.removeEventListener('dragover', this.onWindowDragOver);
    window.removeEventListener('dragenter', this.onWindowDragEnter);
    window.removeEventListener('dragleave', this.onWindowDragLeave);
    window.removeEventListener('drop', this.onWindowDrop);
    window.removeEventListener('paste', this.onWindowPaste);
    this.overlay.remove();
  }
}
