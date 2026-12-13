/**
 * ui/progress.js — 两阶段进度条 + aria-live 状态行（SYSTEM-DESIGN §2.4 / UI-DESIGN §2.6、§4.2）。
 *
 * 阶段文案规范（§4.2，逐字落地）：
 *  - model: "Loading the AI model — first time only (~40 MB). Hang tight…"
 *  - infer（≤2000px）: "Removing background…"
 *  - infer（>2000px）: "Removing background — larger image, this can take up to 30 seconds."
 *  - done: "Done — {w}×{h} px, processed on your device."（由控制器 setMessage）
 *
 * 结构约定（index.html）：
 *   <div data-progress>
 *     <p data-progress-status role="status" aria-live="polite"></p>
 *     <div data-progress-bar role="progressbar" aria-valuemin="0" aria-valuemax="100">
 *       <div data-progress-fill></div>
 *     </div>
 *   </div>
 */

/** 阶段默认文案（UI-DESIGN §4.2 逐字） */
const PHASE_COPY = /** @type {const} */ ({
  model: 'Loading the AI model — first time only (~40 MB). Hang tight…',
  infer: 'Removing background…',
});

/** @typedef {'idle' | 'model' | 'infer' | 'done'} ProgressPhase */

/** @typedef {{ setPhase(p: ProgressPhase): void, setPercent(n: number | null): void, setMessage(text: string): void, reset(): void }} ProgressUI */

/**
 * @param {HTMLElement} el 包含 data-progress-* 元素的容器
 * @returns {ProgressUI}
 */
export function createProgressUI(el) {
  const statusEl = /** @type {HTMLElement} */ (el.querySelector('[data-progress-status]'));
  const barEl = /** @type {HTMLElement} */ (el.querySelector('[data-progress-bar]'));
  const fillEl = /** @type {HTMLElement} */ (el.querySelector('[data-progress-fill]'));

  /** @type {ProgressPhase} */
  let phase = 'idle';

  function showBar() {
    barEl.hidden = false;
  }

  return {
    /** 切换阶段：写入该阶段的默认文案；model/infer 阶段展示进度条 */
    setPhase(p) {
      phase = p;
      if (p === 'model' || p === 'infer') {
        showBar();
        statusEl.textContent = PHASE_COPY[p];
      } else if (p === 'done') {
        barEl.hidden = true;
      } else {
        barEl.hidden = true;
      }
    },

    /**
     * 更新百分比。null = 不确定态（推理无字节数语义）→ 隐藏进度条，只留状态文案。
     * @param {number | null} n
     */
    setPercent(n) {
      if (n === null) {
        barEl.hidden = true;
        return;
      }
      if (phase === 'idle') phase = 'model';
      showBar();
      const clamped = Math.max(0, Math.min(100, n));
      fillEl.style.width = `${clamped}%`;
      barEl.setAttribute('aria-valuenow', String(Math.round(clamped)));
    },

    /** 状态行文本（aria-live="polite" 播报）；同时用于完成态与多文件提示 */
    setMessage(text) {
      statusEl.textContent = text;
    },

    /** 回到空闲：隐藏进度条、清空状态行 */
    reset() {
      phase = 'idle';
      barEl.hidden = true;
      fillEl.style.width = '0%';
      statusEl.textContent = '';
    },
  };
}
