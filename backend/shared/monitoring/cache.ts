import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { logWarn } from '../logger.js';

interface MemoryEntry<T> {
  value: T;
  cachedAt: string;
  expiresAtMs: number;
}

const MAX_MEMORY_CACHE_ENTRIES = 100;
const memoryCache = new Map<string, MemoryEntry<unknown>>();

function setBoundedMemoryCache(key: string, entry: MemoryEntry<unknown>, nowMs: number): void {
  if (!memoryCache.has(key) && memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    for (const [k, existing] of memoryCache.entries()) {
      if (existing.expiresAtMs <= nowMs) {
        memoryCache.delete(k);
      }
    }
    while (memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey === undefined) break;
      memoryCache.delete(oldestKey);
    }
  }
  memoryCache.set(key, entry);
}

export const TIME_RANGE_CONFIG = {
  '1h': { durationMs: 3_600_000, periodSeconds: 60, cacheTtlSeconds: 60 },
  '6h': { durationMs: 21_600_000, periodSeconds: 300, cacheTtlSeconds: 60 },
  '24h': { durationMs: 86_400_000, periodSeconds: 900, cacheTtlSeconds: 180 },
  '7d': { durationMs: 604_800_000, periodSeconds: 3_600, cacheTtlSeconds: 300 },
  '30d': { durationMs: 2_592_000_000, periodSeconds: 21_600, cacheTtlSeconds: 600 }
} as const;

export type MonitoringTimeRange = keyof typeof TIME_RANGE_CONFIG;

export interface MonitoringCacheResult<T> {
  data: T;
  cachedAt: string;
  fromCache: boolean;
  stale: boolean;
  warning?: string;
}

export interface MonitoringCacheOptions<T> {
  ddb: { send(command: unknown): Promise<Record<string, unknown>> };
  tableName: string;
  cacheKey: string;
  ttlSeconds: number;
  forceRefresh?: boolean;
  fetcher: () => Promise<T>;
}

export async function withMonitoringCache<T>(options: MonitoringCacheOptions<T>): Promise<MonitoringCacheResult<T>> {
  const { ddb, tableName, cacheKey, ttlSeconds, forceRefresh = false, fetcher } = options;
  const key = `${tableName}:${cacheKey}`;
  const nowMs = Date.now();
  const memory = memoryCache.get(key) as MemoryEntry<T> | undefined;
  let fallback: { value: T; cachedAt: string; expiresAtMs: number } | undefined = memory;

  if (!forceRefresh && memory && memory.expiresAtMs > nowMs) {
    return { data: memory.value, cachedAt: memory.cachedAt, fromCache: true, stale: false };
  }

  let cachedRecord: Record<string, unknown> | undefined;
  try {
    const result = await ddb.send(new GetCommand({
      TableName: tableName,
      Key: { PK: 'CACHE#MONITORING', SK: cacheKey }
    }));
    cachedRecord = result.Item as Record<string, unknown> | undefined;
    if (cachedRecord && Object.prototype.hasOwnProperty.call(cachedRecord, 'payload')) {
      const cachedAt = String(cachedRecord.cachedAt || new Date(0).toISOString());
      const expiresAtMs = Number(cachedRecord.expiresAtMs || 0);
      fallback = { value: cachedRecord.payload as T, cachedAt, expiresAtMs };
      if (!forceRefresh && expiresAtMs > nowMs) {
        setBoundedMemoryCache(key, fallback, nowMs);
        return { data: fallback.value, cachedAt, fromCache: true, stale: false };
      }
    }
  } catch {
    // A cache read failure must not block an uncached monitoring request.
  }

  try {
    const value = await fetcher();
    const cachedAt = new Date().toISOString();
    const expiresAtMs = Date.now() + ttlSeconds * 1000;
    const entry = { value, cachedAt, expiresAtMs };
    setBoundedMemoryCache(key, entry, Date.now());
    try {
      await ddb.send(new PutCommand({
        TableName: tableName,
        Item: {
          PK: 'CACHE#MONITORING',
          SK: cacheKey,
          payload: value,
          cachedAt,
          expiresAtMs,
          expire_at: Math.floor(Date.now() / 1000) + ttlSeconds
        }
      }));
    } catch (putErr) {
      logWarn('MONITORING_CACHE_PUT_FAILED', {
        cacheKey,
        error: putErr instanceof Error ? putErr.message : String(putErr)
      });
    }
    return { data: value, cachedAt, fromCache: false, stale: false };
  } catch (error) {
    if (fallback) {
      const message = error instanceof Error ? error.message : 'Nguồn dữ liệu tạm thời không khả dụng.';
      return {
        data: fallback.value,
        cachedAt: fallback.cachedAt,
        fromCache: true,
        stale: true,
        warning: `Đang dùng dữ liệu lưu đệm cũ: ${message}`
      };
    }
    throw error;
  }
}

export function clearMonitoringMemoryCache(): void {
  memoryCache.clear();
}
