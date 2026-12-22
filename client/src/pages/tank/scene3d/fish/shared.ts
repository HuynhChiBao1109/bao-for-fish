/**
 * Things many fish use at once: a geometry per body shape, a skin per look.
 * Each is made when the first fish asks for it, counted, and freed when the
 * last fish using it is gone.
 */
export class Shared<T> {
  private entries = new Map<string, { value: T; users: number }>();
  private free: (value: T) => void;

  constructor(free: (value: T) => void) {
    this.free = free;
  }

  take(key: string, make: () => T): T {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { value: make(), users: 0 };
      this.entries.set(key, entry);
    }
    entry.users += 1;
    return entry.value;
  }

  give(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.users -= 1;
    if (entry.users > 0) return;
    this.entries.delete(key);
    this.free(entry.value);
  }

  /** How many are alive, for the lab's read-out. */
  get size(): number {
    return this.entries.size;
  }
}
