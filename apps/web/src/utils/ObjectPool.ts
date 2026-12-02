export interface Poolable {
  active: boolean;
}

/**
 * Fixed-capacity ring-buffered object pool to eliminate per-frame GC allocations
 * for tracers, ejected shells, impact sparks, and debris particles.
 */
export class ObjectPool<T extends Poolable> {
  public readonly items: T[];
  private cursor = 0;

  constructor(capacity: number, factory: (index: number) => T) {
    this.items = new Array<T>(capacity);
    for (let i = 0; i < capacity; i++) {
      this.items[i] = factory(i);
      this.items[i].active = false;
    }
  }

  /**
   * Acquires an inactive slot, or recycles the oldest slot if pool is saturated.
   */
  public acquire(): T {
    const len = this.items.length;
    for (let i = 0; i < len; i++) {
      const idx = (this.cursor + i) % len;
      if (!this.items[idx].active) {
        this.cursor = (idx + 1) % len;
        this.items[idx].active = true;
        return this.items[idx];
      }
    }
    const recycled = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % len;
    recycled.active = true;
    return recycled;
  }

  public releaseAll(onRelease?: (item: T) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (item.active) {
        item.active = false;
        onRelease?.(item);
      }
    }
    this.cursor = 0;
  }
}
