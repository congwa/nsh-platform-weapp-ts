// 较新的内置方法：iOS 15.4 以前和较旧的安卓没有，运行时、依赖和应用都会用到。

const add = (on: any, methods: Record<string, any>) => {
  for (const name of Object.keys(methods)) if (!on[name]) Object.defineProperty(on, name, { value: methods[name], writable: true, configurable: true })
}
function at(this: any, i: number) {
  i = Math.trunc(i) || 0
  return this[i < 0 ? this.length + i : i]
}
function findLastIndex(this: any[], test: (v: any, i: number, all: any[]) => unknown, self?: any) {
  for (let i = this.length - 1; i >= 0; i--) if (test.call(self, this[i], i, this)) return i
  return -1
}
function findLast(this: any[], test: any, self?: any) {
  return this[findLastIndex.call(this, test, self)]
}
add(Object, { hasOwn: (o: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(o, key) })
add(Array.prototype, {
  at, findLast, findLastIndex,
  toReversed(this: any[]) { return [...this].reverse() },
  toSorted(this: any[], by?: any) { return [...this].sort(by) },
})
add(String.prototype, {
  at(this: string, i: number) { return at.call(this, i) },
  replaceAll(this: string, find: any, to: any) {
    if (find instanceof RegExp) return this.replace(find, to)
    return this.replace(new RegExp(String(find).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'g'), to)
  },
})
