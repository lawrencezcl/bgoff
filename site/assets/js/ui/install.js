/**
 * ui/install.js — PWA 安装入口（SYSTEM-DESIGN §3.4，M1）。
 *
 * Chromium/Edge/Firefox：捕获 `beforeinstallprompt`（preventDefault 阻止浏览器默认
 * 迷你横幅）→ 顶栏「Install App」按钮出现；点击触发原生安装对话框；
 * `appinstalled` 或已处于 standalone 显示模式时按钮隐藏。
 *
 * iOS Safari：不支持 beforeinstallprompt —— 按规范以一次性 `beforeunload`
 * 原生提示替代（用户离开页面前得到一次"保留本站"提醒；原生对话框文案不可定制，
 * iOS 引导添加主屏幕的完整说明在 about/privacy 页文字中）。
 *
 * 结构约定（index.html / batch.html header）：
 *   <button type="button" class="btn btn-install" data-install hidden>Install App</button>
 */

/** 是否已以独立窗口（安装态）运行 */
function isStandalone() {
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia && window.matchMedia('(display-mode: minimal-ui)').matches) return true;
  } catch { /* matchMedia 不可用按非安装态处理 */ }
  // iOS Safari 安装态专有标记
  return /** @type {any} */ (navigator).standalone === true;
}

/** iOS 检测（iPadOS 13+ 桌面型 UA 需兼看触摸 + Mac 平台特征） */
function isIOS() {
  const ua = navigator.userAgent || '';
  const classic = /iphone|ipod|ipad/i.test(ua);
  const ipadDesktop = /Macintosh/i.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document;
  return classic || ipadDesktop;
}

/** @returns {boolean} 环境是否根本不支持安装（无 SW 的浏览器等） */
function canInstall() {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator;
}

/**
 * 初始化安装入口。幂等：重复调用只绑定一次。
 * @returns {void}
 */
export function initInstallPrompt() {
  const btn = /** @type {HTMLButtonElement | null} */ (document.querySelector('[data-install]'));
  if (!btn || !canInstall() || isStandalone()) return;
  if (/** @type {any} */ (btn).dataset.installBound === '1') return;
  /** @type {any} */ (btn).dataset.installBound = '1';

  /** @type {{ prompt(): void, userChoice: Promise<{outcome: string}> } | null} */
  let deferred = null;

  window.addEventListener('beforeinstallprompt', (/** @type {Event} */ e) => {
    e.preventDefault(); // 阻止浏览器默认迷你横幅，换成顶栏按钮
    deferred = /** @type {any} */ (e);
    btn.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    btn.hidden = true; // 已安装 → 隐藏（任务要求）
  });

  btn.addEventListener('click', () => {
    if (!deferred) return;
    const promptEvent = deferred;
    deferred = null;
    promptEvent.prompt();
    promptEvent.userChoice?.then((/** @type {{ outcome: string }} */ choice) => {
      if (choice.outcome !== 'accepted') btn.hidden = true; // 用户拒绝后不再骚扰，重访重新评估
    }).catch(() => { /* 用户选择不可得：静默 */ });
  });

  /* iOS 替代路径：一次性 beforeunload 提示（规范指定）。
   * 首次真实交互后才布防，且只触发一次——避免每次导航都弹离开确认。 */
  if (isIOS()) {
    let armed = false;
    let fired = false;
    const arm = () => {
      if (armed || fired) return;
      armed = true;
      window.addEventListener('beforeunload', (/** @type {BeforeUnloadEvent} */ e) => {
        if (fired || isStandalone()) return;
        fired = true;
        e.preventDefault();
        e.returnValue = ''; // Chrome 遗留要求；触发浏览器原生离开确认
      }, { capture: true });
    };
    window.addEventListener('pointerdown', arm, { once: true, passive: true });
    window.addEventListener('keydown', arm, { once: true });
  }
}
