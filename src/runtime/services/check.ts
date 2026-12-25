// 应用传进来的参数：不对时报错，和官方一样。

export const type = (message: string) => new TypeError(message)
export const range = (message: string) => new RangeError(message)

/** 只能是这几个值之一；没给时用 `fallback`。 */
export function oneOf<T extends string>(what: string, value: any, all: readonly T[], fallback?: T): T {
  if (value === undefined || value === null) {
    if (fallback !== undefined) return fallback
  } else if (all.includes(value)) return value
  throw type(`${what} 要是 ${all.map((x) => JSON.stringify(x)).join('、')} 之一，给的是 ${JSON.stringify(value) ?? String(value)}`)
}
/** `min` 到 `max` 之间的数；没给时用 `fallback`。 */
export function between(what: string, value: any, min: number, max: number, fallback?: number): number {
  if ((value === undefined || value === null) && fallback !== undefined) return fallback
  if (typeof value !== 'number') throw type(`${what} 要是数`)
  if (!(value >= min && value <= max)) throw range(max === Infinity ? `${what} 不能小于 ${min}，给的是 ${value}` : `${what} 要在 ${min} 到 ${max} 之间，给的是 ${value}`)
  return value
}
