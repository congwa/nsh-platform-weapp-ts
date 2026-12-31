// 拖到滚动区边上时自己滚。数值取自官方的 `autoscroll.rs`。

/** 滚动一次隔这么久：每次是一次 `setData`。 */
export const ROLL_MS = 48
/** 离两边 16 以内开始滚，越靠外越快；是官方每 16 毫秒滚的距离。 */
export function edgeSpeed(at: number, length: number) {
  if (length <= 0) return 0
  const zone = Math.min(16, length / 4)
  const ramp = (past: number) => 12 + Math.min(1, past / (zone + 80)) * 52
  return at > length - zone ? ramp(at - length + zone) : at < zone ? -ramp(zone - at) : 0
}
