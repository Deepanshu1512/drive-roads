export interface TileCacheEntry<T> {
  key: string;
  data: T;
  byteSize: number;
  refCount: number;
  lastAccessMs: number;
}

export interface TileCacheTelemetry {
  activeTiles: number;
  totalBytes: number;
  maxBytes: number;
  cacheHits: number;
  cacheMisses: number;
  evictions: number;
  inFlightRequests: number;
  cancelledRequests: number;
  deduplicatedRequests: number;
}

export interface TileCacheOptions<T> {
  maxBytes: number;
  maxTiles: number;
  onDispose?: (entry: TileCacheEntry<T>) => void;
}

/**
 * Bounded LRU tile cache with reference counting, in-flight request deduplication,
 * AbortController cancellation, and live streaming telemetry.
 */
export class TileCacheManager<T> {
  private entries = new Map<string, TileCacheEntry<T>>();
  private inFlight = new Map<string, { promise: Promise<T>; controller: AbortController }>();
  private totalBytes = 0;
  private clock = 0;

  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private cancelled = 0;
  private deduplicated = 0;

  constructor(private readonly opts: TileCacheOptions<T>) {}

  public acquire(key: string): T | null {
    const entry = this.entries.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    entry.refCount += 1;
    entry.lastAccessMs = ++this.clock;
    return entry.data;
  }

  public release(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.refCount = Math.max(0, entry.refCount - 1);
    this.evictIfNeeded();
  }

  public put(key: string, data: T, byteSize: number, initialRefCount = 0): void {
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.byteSize;
      existing.data = data;
      existing.byteSize = Math.max(0, byteSize);
      existing.lastAccessMs = ++this.clock;
      existing.refCount = Math.max(existing.refCount, initialRefCount);
      this.totalBytes += existing.byteSize;
    } else {
      const entry: TileCacheEntry<T> = {
        key,
        data,
        byteSize: Math.max(0, byteSize),
        refCount: initialRefCount,
        lastAccessMs: ++this.clock,
      };
      this.entries.set(key, entry);
      this.totalBytes += entry.byteSize;
    }
    this.evictIfNeeded();
  }

  /**
   * Deduplicate concurrent requests for the same tile key and support cancellation.
   */
  public loadOrJoin(
    key: string,
    loader: (signal: AbortSignal) => Promise<{ data: T; byteSize: number }>
  ): Promise<T> {
    const cached = this.acquire(key);
    if (cached !== null) {
      return Promise.resolve(cached);
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      this.deduplicated += 1;
      return pending.promise;
    }

    const controller = new AbortController();
    const promise = loader(controller.signal)
      .then(({ data, byteSize }) => {
        this.inFlight.delete(key);
        this.put(key, data, byteSize, 1);
        return data;
      })
      .catch(err => {
        this.inFlight.delete(key);
        throw err;
      });

    this.inFlight.set(key, { promise, controller });
    return promise;
  }

  public cancel(key: string): boolean {
    const pending = this.inFlight.get(key);
    if (!pending) return false;
    pending.controller.abort();
    this.inFlight.delete(key);
    this.cancelled += 1;
    return true;
  }

  public evictIfNeeded(): number {
    let count = 0;
    while (this.entries.size > this.opts.maxTiles || this.totalBytes > this.opts.maxBytes) {
      let victim: TileCacheEntry<T> | null = null;
      for (const entry of this.entries.values()) {
        // Never evict tiles still held by active scene / physics references
        if (entry.refCount > 0) continue;
        if (!victim || entry.lastAccessMs < victim.lastAccessMs) {
          victim = entry;
        }
      }
      if (!victim) break;
      this.entries.delete(victim.key);
      this.totalBytes -= victim.byteSize;
      this.evictions += 1;
      count += 1;
      this.opts.onDispose?.(victim);
    }
    return count;
  }

  public getTelemetry(): TileCacheTelemetry {
    return {
      activeTiles: this.entries.size,
      totalBytes: this.totalBytes,
      maxBytes: this.opts.maxBytes,
      cacheHits: this.hits,
      cacheMisses: this.misses,
      evictions: this.evictions,
      inFlightRequests: this.inFlight.size,
      cancelledRequests: this.cancelled,
      deduplicatedRequests: this.deduplicated,
    };
  }

  public clearAll(): void {
    for (const pending of this.inFlight.values()) {
      pending.controller.abort();
      this.cancelled += 1;
    }
    this.inFlight.clear();
    for (const entry of this.entries.values()) {
      this.opts.onDispose?.(entry);
    }
    this.entries.clear();
    this.totalBytes = 0;
  }
}
