// 更新耗时的统计。Node 里的测试也用，不能导入 nsh 的模块。

/** 一次更新，来自 `setUpdatePerformanceListener`（`weapp/probe`）。时间是毫秒。 */
export interface Update { id: number; parent: number | null; merged: boolean; pending: number; start: number; end: number }

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
}

/** 独立的更新：合并进别的更新的、别的更新带起来的不重复算。 */
export function separate(updates: Update[]): Update[] {
  const ids = new Set(updates.map((u) => u.id));
  return updates.filter((u) => !u.merged && !(u.parent !== null && u.parent !== u.id && ids.has(u.parent)) && [u.pending, u.start, u.end].every(Number.isFinite));
}

/** 每次更新从开始排队到运算结束的时间。 */
export const durations = (updates: Update[]) => separate(updates).map((u) => u.end - u.pending);

/**
 * 每次按键到它引起的最后一次更新结束的时间：在这次按键之后、下次按键之前开始排队的更新算它的。
 * 时间戳和 `Date.now()` 不是同一个起点的基础库算不出来，返回空的。
 */
export function delays(keys: number[], updates: Update[]): number[] {
  const all = separate(updates);
  return keys.flatMap((at, i) => {
    const own = all.filter((u) => u.pending >= at && u.pending < (keys[i + 1] ?? at + 5000));
    return own.length ? [Math.max(...own.map((u) => u.end)) - at] : [];
  });
}
