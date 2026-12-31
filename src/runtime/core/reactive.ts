// 信号图：signal / computed / effect，以及它们的归属（owner）。
// 语义对照 nsh：读取时订阅；同一批里的写入合并；归属释放时连带释放。

import { AbortController } from '../realm/events.ts'

const CLEAN = 0
const CHECK = 1
const DIRTY = 2

export interface Accessor<T> { (): T }
export interface Signal<T> extends Accessor<T> {
  set(value: T): void
  update(fn: (value: T) => T): void
}
type Equals = false | ((a: any, b: any) => boolean)
export interface SignalOptions { equals?: Equals }

/** 释放的单位：组件、效果、列表的一行。 */
export interface Owner {
  parent: Owner | null
  children: Set<Owner> | null
  cleanups: (() => void)[] | null
  context: Map<object, unknown> | null
  disposed: boolean
}

interface Source {
  value: any
  equals: Equals
  observers: Set<Computation> | null
}

interface Computation extends Source, Owner {
  fn: (previous: any) => any
  state: 0 | 1 | 2
  sources: Set<Source> | null
  /** 0 computed，1 渲染效果，2 用户效果（渲染之后运行）。 */
  kind: 0 | 1 | 2
  running: boolean
  ran: boolean
  /** 上一次计算抛出的错误（只有 computed 记着）：读它的地方得到同一个错误。 */
  failed: { error: unknown } | null
}

let owner: Owner | null = null
let listener: Computation | null = null
let depth = 0
let flushing = false
let renders: Computation[] = []
let effects: Computation[] = []
/** 每批结束时调用：把界面的变化发出去。 */
let settled: (() => void) | null = null
/** 清理函数抛出、又没有错误边界接住的错误：这一批结束时抛出。 */
let loose: { error: unknown } | null = null

export const onSettled = (fn: (() => void) | null) => void (settled = fn)
export const signals = new WeakSet<Function>()
export const memos = new WeakSet<Function>()

const same = (source: Source, next: unknown) => source.equals !== false && (source.equals || Object.is)(source.value, next)

function makeOwner(parent: Owner | null): Owner {
  const made: Owner = { parent, children: null, cleanups: null, context: null, disposed: false }
  if (parent) (parent.children ||= new Set()).add(made)
  return made
}

function track(source: Source) {
  if (!listener || listener.disposed) return
  ;(source.observers ||= new Set()).add(listener)
  ;(listener.sources ||= new Set()).add(source)
}

function mark(node: Computation, state: 1 | 2) {
  if (node.state >= state) return
  const was = node.state
  node.state = state
  if (was !== CLEAN) return
  if (node.kind === 1) renders.push(node)
  else if (node.kind === 2) effects.push(node)
  if (node.observers) for (const o of node.observers) mark(o, CHECK)
}

function write(source: Source, value: unknown) {
  if (same(source, value)) return
  source.value = value
  if (!source.observers) return
  for (const o of [...source.observers]) mark(o, DIRTY)
  if (!depth) flush()
}

function release(node: Owner) {
  if (node.children) {
    const kids = node.children
    node.children = null
    for (const child of [...kids].reverse()) dispose(child)
  }
  if (node.cleanups) {
    const list = node.cleanups
    node.cleanups = null
    for (let i = list.length - 1; i >= 0; i--) {
      try {
        run(null, null, list[i])
      } catch (error) {
        // 其余的照常清理。
        const boundary = lookup(BOUNDARY, node) as Signal<any>
        if (!boundary) loose ||= { error }
        else if (!caught.has(boundary)) caught.set(boundary, error)
      }
    }
  }
  const own = node as Computation
  if (own.sources) {
    for (const s of own.sources) s.observers?.delete(own)
    own.sources = null
  }
}

function dispose(node: Owner) {
  if (node.disposed) return
  node.disposed = true
  release(node)
  node.parent?.children?.delete(node)
}

function run<T>(nextOwner: Owner | null, nextListener: Computation | null, fn: () => T): T {
  const [o, l] = [owner, listener]
  owner = nextOwner
  listener = nextListener
  try {
    return fn()
  } finally {
    owner = o
    listener = l
  }
}

function recompute(node: Computation) {
  if (node.running) throw new Error('computed 依赖了自己')
  release(node)
  node.context = null
  node.state = CLEAN
  node.failed = null
  node.running = true
  try {
    const next = run(node, node, () => node.fn(node.value))
    // 第一次没有旧值可比。
    if (node.kind || !node.ran || !same(node, next)) {
      node.ran = true
      node.value = next
      changed(node)
    }
  } catch (error) {
    if (node.kind) throw error
    // 失败的一次里建的东西不留；读它的地方要重算，才会看到错误。
    const kids = node.children
    node.children = null
    if (kids) for (const child of [...kids].reverse()) dispose(child)
    node.failed = { error }
    changed(node)
  } finally {
    node.running = false
  }
}

function changed(node: Computation) {
  if (node.observers) for (const o of node.observers) if (o.state === CHECK) o.state = DIRTY
}

/** 让它是最新的：来源真的变了才重算。 */
function refresh(node: Computation) {
  if (node.disposed || node.state === CLEAN) return
  if (node.state === CHECK) {
    for (const s of [...(node.sources || [])]) {
      if ('fn' in s) refresh(s as Computation)
      if ((node.state as number) === DIRTY) break
    }
    if (node.state === CHECK) {
      node.state = CLEAN
      return
    }
  }
  recompute(node)
}

function flush() {
  if (flushing) return
  flushing = true
  depth++
  let failed: { error: unknown } | null = null
  let rounds = 0
  try {
    while (renders.length || effects.length || caught.size) {
      if (++rounds > 1000) {
        for (const node of [...renders, ...effects]) node.state = CLEAN
        renders = []
        effects = []
        throw new Error('效果互相触发，没有停下')
      }
      const list = renders.length ? renders : effects
      if (list === renders) renders = []
      else effects = []
      for (const node of list) {
        try {
          // 归属先更新：外层重算会释放里面的，不必再跑。
          if (!node.disposed) refreshOwners(node)
          refresh(node)
        } catch (error) {
          failed ||= { error }
        }
      }
      if (caught.size) {
        const pending = [...caught]
        caught.clear()
        for (const [boundary, error] of pending) if (untracked(boundary) === undefined) boundary.set([error])
      }
    }
  } finally {
    depth--
    flushing = false
  }
  failed ||= loose
  loose = null
  settled?.()
  if (failed) throw failed.error
}

function refreshOwners(node: Owner) {
  const chain: Computation[] = []
  for (let o = node.parent; o; o = o.parent) if ('fn' in o) chain.push(o as Computation)
  for (const o of chain.reverse()) if (!node.disposed) refresh(o)
}

export function signal<T>(value?: T, options?: SignalOptions): Signal<T> {
  const source: Source = { value, equals: options?.equals ?? null, observers: null }
  if (source.equals === null) source.equals = Object.is
  const read = (() => {
    track(source)
    return source.value
  }) as Signal<T>
  read.set = (next) => write(source, next)
  read.update = (fn) => write(source, untracked(() => fn(source.value)))
  signals.add(read)
  return read
}

function computation(fn: (previous: any) => any, kind: 0 | 1 | 2, equals?: Equals): Computation {
  const made = Object.assign(makeOwner(owner), { fn, kind, value: undefined, equals: equals ?? Object.is, observers: null, state: DIRTY, sources: null, running: false, ran: false, failed: null }) as Computation
  return made
}

export function computed<T>(fn: (previous?: T) => T, options?: SignalOptions): Accessor<T> {
  const node = computation(guard(fn), 0, options?.equals)
  const read = () => {
    const before = node.failed
    refresh(node)
    // 失败了也要订阅，来源变了才会再来读。
    track(node)
    if (before && node.failed === before && !listener) retry(node)
    if (node.failed) throw node.failed.error
    return node.value as T
  }
  memos.add(read)
  return read
}

/** 在效果之外读一个失败的 computed：再算一次，成功了就通知读过它的地方。 */
function retry(node: Computation) {
  if (node.running || node.disposed) return
  recompute(node)
  if (node.failed || !node.observers) return
  for (const o of [...node.observers]) mark(o, DIRTY)
  if (!depth) flush()
}

export function renderEffect<T>(fn: (previous?: T) => T, initial?: T) {
  const node = computation(guard(fn), 1)
  node.value = initial
  depth++
  try {
    recompute(node)
  } finally {
    depth--
  }
  if (!depth) flush()
}

export function effect(fn: () => void | (() => void)) {
  const node = computation(
    guard(() => {
      const stop = fn()
      if (typeof stop === 'function') cleanup(stop)
    }),
    2,
  )
  effects.push(node)
  if (!depth) flush()
}

export function batch<T>(fn: () => T): T {
  depth++
  try {
    return fn()
  } finally {
    if (--depth === 0) flush()
  }
}

export const untracked = <T>(fn: () => T): T => run(owner, null, fn)
export const getOwner = () => owner
export const runWithOwner = <T>(to: Owner | null, fn: () => T): T => run(to, null, fn)

export function cleanup(fn: () => void) {
  if (!owner) return fn
  ;(owner.cleanups ||= []).push(fn)
  return fn
}

export function root<T>(fn: (dispose: () => void) => T): T {
  const made = makeOwner(null)
  made.parent = owner
  return run(made, null, () =>
    fn(() => {
      dispose(made)
      if (!depth && (loose || caught.size)) flush()
    }),
  )
}

// 上下文和错误边界 ----------------------------------------------------------

function lookup(key: object, from = owner): unknown {
  for (let o = from; o; o = o.parent) if (o.context?.has(key)) return o.context.get(key)
}
const provide = (key: object, value: unknown) => void (owner.context ||= new Map()).set(key, value)

const BOUNDARY = {}
const caught = new Map<Signal<any>, unknown>()

/** 出错时交给最近的 `ErrorBoundary`；没有时原样抛出。 */
export function protect<T>(fn: () => T): T {
  try {
    return fn()
  } catch (error) {
    const boundary = lookup(BOUNDARY) as Signal<any>
    if (!boundary) throw error
    if (!caught.has(boundary)) caught.set(boundary, error)
    if (!depth) flush()
  }
}
const guard = <A extends any[], T>(fn: (...args: A) => T) => (...args: A) => protect(() => fn(...args))

/** 调用事件处理函数：不属于任何归属，出错交给登记它的地方的边界。 */
export function listen<T>(from: Owner | null, fn: () => T): T {
  return batch(() => {
    try {
      return run(null, null, fn)
    } catch (error) {
      const boundary = lookup(BOUNDARY, from) as Signal<any>
      if (!boundary) throw error
      caught.set(boundary, error)
    }
  })
}

export const memoize = (value: any): any => (typeof value === 'function' ? computed(() => memoize(value())) : Array.isArray(value) ? value.map(memoize) : value)

/** 只有一个子节点时，表达式写在读取 `children` 的地方：要在自己的 memo 里读才会跟着变。 */
const childrenOf = (props: { children?: any }) => computed(() => memoize(props.children), { equals: (a, b) => !Array.isArray(a) && Object.is(a, b) })

export interface Context<T> extends Accessor<T> {
  Provider(props: { value: T; children?: any }): any
}

export function context<T>(fallback?: T): Context<T> {
  const key = {}
  const read = (() => {
    for (let o = owner; o; o = o.parent) if (o.context?.has(key)) return o.context.get(key)
    return fallback
  }) as Context<T>
  read.Provider = (props) => {
    const parent = owner
    return root((stop) => {
      if (parent) run(parent, null, () => cleanup(stop))
      provide(key, props.value)
      return childrenOf(props)
    })
  }
  return read
}

export function ErrorBoundary(props: { fallback: any; children?: any }) {
  const failed = signal<[unknown] | undefined>(undefined)
  return computed(() => {
    const state = failed()
    if (state) return untracked(() => {
        // 只读一次：每读一次 JSX 属性就新建一份元素。
        const fallback = props.fallback
        return typeof fallback === 'function' ? fallback(state[0], () => failed.set(undefined)) : fallback
      })
    return computed(() => {
      provide(BOUNDARY, failed)
      return childrenOf(props)
    })
  })
}

export function linkedSignal<T>(fn: () => T, options?: SignalOptions): Signal<T> {
  let runs = 0
  const source = computed(() => ({ value: fn(), run: ++runs }))
  const local = signal<{ value: T; run: number }>(undefined, { equals: false })
  const value = computed(() => {
    const s = source()
    const l = local()
    return l !== undefined && l.run === s.run ? l.value : s.value
  }, options)
  const read = (() => value()) as Signal<T>
  read.set = (next) => local.set({ value: next, run: untracked(source).run })
  read.update = (f) => read.set(f(untracked(value)))
  signals.add(read)
  return read
}

const LOADING = {}

export function Loading(props: { fallback?: any; children?: any }) {
  const count = signal(0)
  const view = computed(() => {
    provide(LOADING, count)
    const children = childrenOf(props)
    untracked(children)
    return children
  })
  untracked(view)
  let shown = false
  let made = false
  let fallback: any
  return computed(() => {
    if (!shown) {
      if (count() > 0)
        return untracked(() => {
          if (!made) {
            made = true
            const given = props.fallback
            fallback = typeof given === 'function' ? given() : given
          }
          return fallback
        })
      shown = true
    }
    return view
  })
}

/** 第一次加载算在最近的 `Loading` 上；返回的函数放开它。 */
function holdLoading() {
  const count = lookup(LOADING) as Signal<number>
  if (!count) return undefined
  untracked(() => count.set(count() + 1))
  let held = true
  return () => {
    if (!held) return
    held = false
    untracked(() => count.set(Math.max(0, count() - 1)))
  }
}

export function split(props: any, ...groups: string[][]) {
  const used = new Set<string>()
  const picks = groups.map((keys) => {
    const pick = {}
    for (const key of keys) {
      used.add(key)
      Object.defineProperty(pick, key, { enumerable: true, get: () => props[key] })
    }
    return pick
  })
  const rest = {}
  for (const key of Object.keys(props)) if (!used.has(key)) Object.defineProperty(rest, key, { enumerable: true, get: () => props[key] })
  return [...picks, rest]
}

// 异步数据 ------------------------------------------------------------------

type Info = { signal: any; refetching: boolean }

function load(sourced: boolean, source: any, fetcher: any, options: any, tracked: boolean) {
  if (typeof fetcher !== 'function') throw new TypeError('resource: the fetcher is not a function')
  const initial = options != null && 'initialValue' in Object(options)
  const value = signal(initial ? options.initialValue : undefined)
  const error = signal<unknown>(undefined)
  const state = signal(initial ? 'ready' : 'unresolved')
  const trigger = signal(0)
  let loaded = initial
  let current = 0
  let running = false
  let refetching = false
  let controller: any
  let letGo = initial ? undefined : holdLoading()
  if (letGo) cleanup(letGo)
  const settle = (id: number, ok: boolean, result: any) => {
    if (id !== current) return
    running = false
    controller = undefined
    if (ok) loaded = true
    batch(() => {
      if (ok) value.set(result)
      error.set(ok ? undefined : result)
      state.set(ok ? 'ready' : 'errored')
    })
    letGo?.()
  }
  const read = Object.assign(() => value(), {
    loading: () => ['pending', 'refreshing'].includes(state()),
    error: () => error(),
    state: () => state(),
    refetch() {
      refetching = true
      trigger.update((n) => n + 1)
    },
    /** 正在进行的加载不停，结束时换掉这个值。 */
    mutate(next: any) {
      loaded = true
      batch(() => {
        value.set(next)
        error.set(undefined)
        state.set(running ? 'refreshing' : 'ready')
      })
      letGo?.()
      return next
    },
  })
  const key = sourced && typeof source === 'function' && !signals.has(source) ? computed(source) : source
  renderEffect(() => {
    trigger()
    const from: any = sourced ? (typeof key === 'function' ? key() : key) : undefined
    cleanup(() => {
      current++
      running = false
      controller?.abort()
    })
    const again = refetching
    refetching = false
    if (sourced && (from === undefined || from === null || from === false)) {
      state.set(loaded ? 'ready' : 'unresolved')
      letGo?.()
      return
    }
    const id = ++current
    running = true
    controller = new AbortController()
    const info: Info = { signal: controller.signal, refetching: again }
    untracked(() => state.set(loaded ? 'refreshing' : 'pending'))
    let result: any
    try {
      result = tracked ? fetcher(info) : untracked(() => (sourced ? fetcher(from, info) : fetcher(info)))
    } catch (e) {
      untracked(() => settle(id, false, e))
      return
    }
    untracked(() => {
      if (result != null && typeof result.then === 'function') Promise.resolve(result).then((v) => settle(id, true, v), (e) => settle(id, false, e))
      else settle(id, true, result)
    })
  })
  return read
}

export function resource(source: any, fetcher?: any, options?: any) {
  const sourced = typeof fetcher === 'function'
  return sourced ? load(true, source, fetcher, options, false) : load(false, undefined, source, fetcher, false)
}

/** `computed(async fn)` 是读取会被跟踪的 `resource`。 */
export const computedOrLoad = (fn: any, options?: any) => (fn?.[Symbol.toStringTag] === 'AsyncFunction' ? load(false, undefined, fn, options, true) : computed(fn, options))
