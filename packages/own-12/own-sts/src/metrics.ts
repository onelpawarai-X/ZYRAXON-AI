// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Minimal, allocation-light metrics registry shared by every client in the group. */
export interface TimerStats {
  count: number;
  min: number;
  max: number;
  sum: number;
  mean: number;
}

export interface MetricsSnapshot {
  counters: Record<string, number>;
  timers: Record<string, TimerStats>;
}

export class Metrics {
  private readonly counters = new Map<string, number>();
  private readonly timers = new Map<string, TimerStats>();

  increment(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  observe(name: string, value: number): void {
    const current = this.timers.get(name);
    if (!current) {
      this.timers.set(name, { count: 1, min: value, max: value, sum: value, mean: value });
      return;
    }
    current.count += 1;
    current.sum += value;
    current.min = Math.min(current.min, value);
    current.max = Math.max(current.max, value);
    current.mean = current.sum / current.count;
  }

  /** Runs `fn`, recording duration under `<name>.duration` and failures. */
  async time<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      const result = await fn();
      this.observe(`${name}.duration`, performance.now() - start);
      return result;
    } catch (error) {
      this.increment(`${name}.errors`);
      this.observe(`${name}.duration`, performance.now() - start);
      throw error;
    }
  }

  get(name: string): number {
    return this.counters.get(name) ?? 0;
  }

  snapshot(): MetricsSnapshot {
    return {
      counters: Object.fromEntries(this.counters),
      timers: Object.fromEntries(this.timers),
    };
  }

  reset(): void {
    this.counters.clear();
    this.timers.clear();
  }
}
