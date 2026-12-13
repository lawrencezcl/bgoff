/**
 * batch/zip.js — fflate 薄封装（SYSTEM-DESIGN §2.6/§3.3）。
 *
 * 队列只管调度；ZIP 打包细节隔离在本模块（便于 mock 测队列）。
 *  - 流式 Zip：边读边写，避免 zipSync 把全部文件展开成 Uint8Array 的 2× 峰值内存；
 *  - ZipDeflate level 0（store）：PNG 已是 deflate 压缩格式，二次压缩零收益纯耗 CPU。
 *    level 0 时 async worker（AsyncZipDeflate）只有 passthrough 之责，同步流式输出等价
 *    且少一层 blob-URL Worker 依赖（worker 失败环境仍可用），字节输出完全一致；
 *  - 分片收集后 new Blob(chunks)，不做整包拼接；
 *  - fflate 本地 vendor（assets/js/vendor/fflate.js），零运行时第三方请求（CSP 'self'）。
 */

import { Zip, ZipDeflate } from '../vendor/fflate.js';

/** @typedef {{ name: string, blob: Blob }} ZipEntry */

/**
 * 流式打包 ZIP。
 * @param {ZipEntry[]} entries 条目（name 允许重复，由调用方去重）
 * @param {(fraction: number) => void} [onProgress] 0–1（按条目数计）
 * @returns {Promise<Blob>} application/zip
 */
export function createZip(entries, onProgress) {
  return new Promise((resolve, reject) => {
    /** @type {Uint8Array[]} */
    const chunks = [];
    /** Zip 输出回调：data 为增量 Uint8Array，final=true 时为本包最后一片 */
    const zip = new Zip((err, data, final) => {
      if (err) {
        reject(/** @type {Error} */ (err));
        return;
      }
      if (data && data.length) chunks.push(data);
      if (final) resolve(new Blob(/** @type {any} */ (chunks), { type: 'application/zip' }));
    });

    let written = 0;
    let aborted = false;

    (async () => {
      try {
        for (const entry of entries) {
          if (aborted) return;
          const deflate = new ZipDeflate(entry.name, { level: 0 });
          zip.add(deflate);
          // Blob.stream() 分片推入：任一时刻只保留一个分片在内存
          const reader = entry.blob.stream().getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (aborted) break;
            deflate.push(value, false);
          }
          deflate.push(new Uint8Array(0), true);
          written += 1;
          if (onProgress) onProgress(entries.length ? written / entries.length : 1);
        }
        zip.end();
      } catch (err) {
        aborted = true;
        reject(/** @type {Error} */ (err));
      }
    })();
  });
}

/**
 * ZIP 产物命名（P1-1 AC3）：`bgoff-batch-{YYYYMMDD}.zip`
 * @param {Date} [date]
 * @returns {string}
 */
export function batchZipName(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `bgoff-batch-${y}${m}${d}.zip`;
}
