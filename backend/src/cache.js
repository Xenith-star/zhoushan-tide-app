import { createHash } from 'node:crypto';

/** 默认缓存 TTL：15 分钟 */
export const DEFAULT_TTL_MS = 15 * 60 * 1000;
/** 最大缓存条目数，防止大量不同 API Key 导致内存无限增长 */
export const DEFAULT_MAX_ENTRIES = 500;

export class MemoryCache {
  constructor(ttlMs = DEFAULT_TTL_MS, maxEntries = DEFAULT_MAX_ENTRIES) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    this.sweep();
    if (!this.store.has(key) && this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  delete(key) {
    return this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }

  sweep() {
    const now = Date.now();
    for (const [k, entry] of this.store) {
      if (now > entry.expiresAt) this.store.delete(k);
    }
  }

  size() {
    this.sweep();
    return this.store.size;
  }
}

export const cache = new MemoryCache(DEFAULT_TTL_MS);

/**
 * 根据和风 Key/Host 生成短哈希，与 station + date 共同构成缓存键，
 * 避免不同用户 Key 之间互相污染缓存。
 */
export function hashCredentials(key, host) {
  if (!key) return 'anon';
  return createHash('sha256')
    .update(`${key}|${host || ''}`)
    .digest('hex')
    .slice(0, 16);
}

export function dashboardCacheKey(stationId, date, keyHash) {
  return `dashboard|${stationId}|${date}|${keyHash || 'anon'}`;
}
