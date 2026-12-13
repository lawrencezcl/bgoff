/**
 * storage/history.js — IndexedDB 本地历史（SYSTEM-DESIGN §2.7 / §3.6，M1 按 PRD 收敛）。
 *
 * 库：`bgoff-history` v1；object store：
 *  - `results`（keyPath `id`，索引 `ts`）— 完整记录；
 *  - `meta`（keyPath `id`，索引 `ts`）— 容量账本 {id, ts, bytes}，淘汰时免全表读 blob。
 *
 * 记录字段（M1 范围）：id / ts / width / height（原图尺寸）/ mode（背景模式）/
 * thumb（96px dataURL 缩略图）/ result（全尺寸透明 PNG Blob，供回看恢复显示——不重推理）。
 *
 * LRU（P1-3 AC1）：写入后按 meta 账本淘汰——>20 条 或 总量 >50MB 时按 ts 淘汰最旧。
 *
 * fail-soft（P1-3 AC3 / R8）：open() 失败（隐私模式/配额/被策略禁用）返回 null →
 * UI 静默禁用 + 一行说明；本模块绝不抛出到核心流程。
 */

const DB_NAME = 'bgoff-history';
const DB_VERSION = 1;

/** 容量上限（M1：20 条 / 50MB，按 ts LRU） */
export const HISTORY_LIMITS = /** @type {const} */ ({
  maxEntries: 20,
  maxBytes: 50 * 2 ** 20,
});

/** @typedef {{ id: string, ts: number, width: number, height: number, mode: string, thumb: string, result: Blob }} HistoryEntry */

/** @typedef {{ id: string, ts: number, bytes: number }} MetaRecord */

/**
 * @param {IDBRequest<any>} req
 * @returns {Promise<any>}
 */
function asPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

/** @returns {string} uuid（crypto.randomUUID 不可用时退化） */
function uuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class HistoryStore {
  /** @param {IDBDatabase} db */
  constructor(db) {
    this.db = db;
  }

  /**
   * 打开失败（隐私模式/配额/版本阻塞）返回 null → UI 静默禁用（P1-3 AC3）。
   * @returns {Promise<HistoryStore | null>}
   */
  static async open() {
    try {
      if (typeof indexedDB === 'undefined') return null;
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open(DB_NAME, DB_VERSION);
        open.onupgradeneeded = () => {
          const database = open.result;
          if (!database.objectStoreNames.contains('results')) {
            /** @type {IDBObjectStore} */ (database.createObjectStore('results', { keyPath: 'id' }))
              .createIndex('ts', 'ts', { unique: false });
          }
          if (!database.objectStoreNames.contains('meta')) {
            /** @type {IDBObjectStore} */ (database.createObjectStore('meta', { keyPath: 'id' }))
              .createIndex('ts', 'ts', { unique: false });
          }
        };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error ?? new Error('IndexedDB open failed'));
        open.onblocked = () => reject(new Error('IndexedDB open blocked'));
      });
      return new HistoryStore(db);
    } catch {
      return null;
    }
  }

  /**
   * 写入 + LRU 淘汰（同一事务）：>20 条或 >50MB 时按 ts 淘汰最旧（刚写入的除外）。
   * @param {HistoryEntry} entry
   * @returns {Promise<void>}
   */
  async add(entry) {
    const record = /** @type {HistoryEntry} */ ({
      ...entry,
      id: entry.id || uuid(),
      ts: entry.ts || Date.now(),
    });
    await new Promise((resolve, reject) => {
      /** @type {IDBTransaction} */
      const tx = this.db.transaction(['results', 'meta'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('history tx failed'));
      tx.onabort = () => reject(tx.error ?? new Error('history tx aborted'));

      /** @type {IDBObjectStore} */ (tx.objectStore('results')).put(record);
      const meta = /** @type {IDBObjectStore} */ (tx.objectStore('meta'));
      meta.put(/** @type {MetaRecord} */ ({
        id: record.id,
        ts: record.ts,
        bytes: record.result ? record.result.size : 0,
      }));

      /* 容量账本驱动 LRU：ts 升序游标 = 最旧优先 */
      let count = 0;
      let bytes = 0;
      /** @type {MetaRecord[]} */
      const victims = [];
      const cursorReq = meta.index('ts').openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          let overCount = count - HISTORY_LIMITS.maxEntries;
          let overBytes = bytes - HISTORY_LIMITS.maxBytes;
          for (const v of victims) {
            if (overCount <= 0 && overBytes <= 0) break;
            if (v.id === record.id) continue; // 刚写入的不自我淘汰
            meta.delete(v.id);
            tx.objectStore('results').delete(v.id);
            overCount -= 1;
            overBytes -= v.bytes || 0;
          }
          return;
        }
        const value = /** @type {MetaRecord} */ (cursor.value);
        count += 1;
        bytes += value.bytes || 0;
        victims.push(value);
        /** @type {IDBCursor} */ (cursor).continue();
      };
      cursorReq.onerror = () => { /* 游标失败不阻断写入本身 */ };
    });
  }

  /**
   * 按 ts 降序列出记录（含 blob）。
   * @param {number} [limit]
   * @returns {Promise<HistoryEntry[]>}
   */
  async list(limit = HISTORY_LIMITS.maxEntries) {
    try {
      const tx = this.db.transaction('results', 'readonly');
      const all = /** @type {HistoryEntry[]} */ (await asPromise(
        /** @type {IDBObjectStore} */ (tx.objectStore('results')).getAll()
      ));
      return all
        .sort((a, b) => b.ts - a.ts)
        .slice(0, Math.max(0, limit));
    } catch {
      return [];
    }
  }

  /**
   * 回看：按 id 取完整记录（含全尺寸 PNG blob，恢复显示不重推理，P1-3 AC2）。
   * @param {string} id
   * @returns {Promise<HistoryEntry | undefined>}
   */
  async get(id) {
    try {
      const tx = this.db.transaction('results', 'readonly');
      return /** @type {HistoryEntry | undefined} */ (await asPromise(
        /** @type {IDBObjectStore} */ (tx.objectStore('results')).get(id)
      ));
    } catch {
      return undefined;
    }
  }

  /** 清空全部历史（两 store 同步清） */
  async clear() {
    await new Promise((resolve, reject) => {
      const tx = this.db.transaction(['results', 'meta'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('history clear failed'));
      tx.objectStore('results').clear();
      tx.objectStore('meta').clear();
    });
  }

  /** 关闭连接（页面卸载时可选调用） */
  close() {
    this.db.close();
  }
}
