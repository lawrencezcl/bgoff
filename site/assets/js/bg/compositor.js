/**
 * bg/compositor.js — 背景合成（SYSTEM-DESIGN §2.5）。
 *
 * 纯函数式：无 DOM 查询、无事件、零网络、零模型调用——只做 fillRect + drawImage。
 * 这是 P0-4 AC1（300ms 背景切换、无新推理）的结构性保证。
 *
 * @typedef {import('./compositor.js').BgMode} BgMode
 */

/**
 * @typedef {import('../core/image.js').Surface} Surface
 */

/**
 * 背景模式。
 * M0：'transparent' | 'white'；
 * P1-2 扩展：{ kind: 'solid', color } | { kind: 'image', bitmap, fit }（本文件类型先声明，
 * 实现随 P1 交付，composite 的签名保持向后兼容）。
 *
 * @typedef {'transparent' | 'white'
 *   | { kind: 'solid', color: string }
 *   | { kind: 'image', bitmap: ImageBitmap, fit: 'cover' | 'contain' }} BgMode
 */

/**
 * 把全尺寸透明前景 + 背景模式合成为导出画布（尺寸 = fg 尺寸，P0-3 AC1）。
 *
 * target 可传入复用的 OffscreenCanvas/隐藏 canvas（batch 导出路径）；
 * 不传则每次新建（index 单张路径，调用方用完即弃）。
 *
 * 白底语义（P0-4 AC2）：先填纯白 RGB(255,255,255)（不透明），再铺前景——
 * 半透明像素与纯白正确 alpha 混合，无棋盘纹理残留、无杂边。
 *
 * @param {ImageBitmap} fg 全尺寸透明前景
 * @param {BgMode} mode 背景模式
 * @param {HTMLCanvasElement | OffscreenCanvas} [target] 可复用的目标画布
 * @returns {HTMLCanvasElement | OffscreenCanvas} 合成结果画布
 */
export function composite(fg, mode, target) {
  const w = fg.width;
  const h = fg.height;
  const canvas = target ?? createSurface(w, h);
  // 目标画布尺寸必须与前景精确一致（尺寸一致是产品承诺，宁失败不缩水）
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = /** @type {CanvasRenderingContext2D} */ (/** @type {any} */ (canvas).getContext('2d'));

  if (mode === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillRect(0, 0, w, h);
  } else {
    // 'transparent' 及 P1 模式的缺省清底（clearRect 不受 composite op 影响，必然全清）
    ctx.clearRect(0, 0, w, h);
  }

  ctx.drawImage(fg, 0, 0, w, h);
  return canvas;
}

/** 游离画布工厂（优先 OffscreenCanvas；Safari 15 退化游离 canvas，不插入 DOM） */
function createSurface(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
