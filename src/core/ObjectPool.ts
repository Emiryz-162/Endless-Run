// Generic typed object pool.
// All game objects that spawn/despawn use this to avoid GC pressure.
// PERF: releaseAll() on restart — zero allocation, zero garbage collection.

export class ObjectPool<T> {
  private readonly available: T[] = [];
  private readonly inUse: Set<T> = new Set();

  constructor(
    factory: () => T,
    private readonly onReset: (obj: T) => void,
    size: number,
  ) {
    for (let i = 0; i < size; i++) {
      this.available.push(factory());
    }
  }

  acquire(): T | null {
    const obj = this.available.pop();
    if (obj === undefined) return null;  // pool exhausted
    this.inUse.add(obj);
    return obj;
  }

  release(obj: T): void {
    if (!this.inUse.has(obj)) return;
    this.inUse.delete(obj);
    this.onReset(obj);
    this.available.push(obj);
  }

  releaseAll(): void {
    for (const obj of this.inUse) {
      this.onReset(obj);
      this.available.push(obj);
    }
    this.inUse.clear();
  }

  get activeCount(): number { return this.inUse.size; }
  get availableCount(): number { return this.available.length; }
}
