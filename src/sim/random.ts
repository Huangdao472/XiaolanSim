export function createRandom(seed: number) {
  let state = seed >>> 0;

  const next = () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    snapshot() {
      return state >>> 0;
    },
    restore(value: number) {
      state = value >>> 0;
    },
    between(min: number, max: number) {
      return min + next() * (max - min);
    },
    pick<T>(items: T[]): T | undefined {
      if (items.length === 0) return undefined;
      return items[Math.floor(next() * items.length)];
    },
    weighted<T>(items: Array<{ value: T; weight: number }>): T | undefined {
      const valid = items.filter((item) => item.weight > 0);
      const total = valid.reduce((sum, item) => sum + item.weight, 0);
      if (total <= 0) return undefined;
      let cursor = next() * total;
      for (const item of valid) {
        cursor -= item.weight;
        if (cursor <= 0) return item.value;
      }
      return valid[valid.length - 1]?.value;
    },
  };
}

export type SeededRandom = ReturnType<typeof createRandom>;
