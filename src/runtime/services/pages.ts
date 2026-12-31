// 界面怎么分到小程序页面：
// - 首页显示应用的根节点；
// - 铺满窗口的 `NavStack` 每压入一屏，打开一个原生页面，返回手势和返回键由微信处理；
// - 弹层、浮层，以及画在这种栈上面的节点，画在最上面的页面；
// - 超出页面栈上限的屏也画在最上面的页面，盖住它；
// - 其余的栈（弹层里的、只占一部分的）在原处切换。

import { batch } from '../core/reactive.ts'
import { chainOf, contains, emit, type Data, type Node } from '../core/node.ts'
import { beforeCommit, env, mount, push, root, setOnAway, touch, touchKids, wakeUp, warnOnce, type Host } from '../core/tree.ts'
import { movers } from '../input/touch.ts'

/** 微信页面栈最多 10 层，留一层给 `web-view` 等平台页面。 */
const MAX_PAGES = 9
export const MOTION_MS = 300
const RETRY_MS = 1000

export interface Page extends Host { data: any }
/** `node` 为空：打开的途中应用又退回去了，等着关掉。`closing`：是应用要关的，不是用户返回。 */
interface Entry { page: Page; node: Node | null; moves: boolean; closing?: boolean }

/** 打开着的页面，从下到上。 */
const pages: Entry[] = []
export const topPage = (): Entry | null => pages[pages.length - 1] || null
export const stacks = new Set<Node>()
/** 浮层和弹层，按出现的先后。 */
const floating: Node[] = []
export const floats = (): readonly Node[] => floating
let lifted: Node[] = []
let deep: Node[] = []
let ghosts: Data[] = []
let shown: Data[] = []
let wanted: Node[] = []
/** 正在做的一步。微信回报完成（`done`），而且页面真的开了、关了，才算做完：两件事的先后不确定。 */
interface Step { opening: boolean; done: boolean }
let step: Step | null = null
let popping = false
let topChanged: () => void = () => {}
export const onTopChanged = (fn: () => void) => void (topChanged = fn)
/** 应用先处理返回：返回 true 表示处理了。 */
let backHandler: () => boolean = () => false
export const setBackHandler = (fn: () => boolean) => void (backHandler = fn)

setOnAway((node) => {
  if (floating.includes(node) || node.tag === 'screen' || lifted.includes(node)) return
  floating.push(node)
  mount(node)
})
/** 浮层离开了。`leave` 是离开动画的名字。 */
export function dropFloat(node: Node, leave = '') {
  const at = floating.indexOf(node)
  if (at >= 0) floating.splice(at, 1)
  if (leave) haunt(node, leave)
}

/** 已经离开的节点在最上面的页面里播完离开的动画。 */
export function haunt(node: Node, name: string) {
  if (!node.data) return
  const ghost = { ...node.data, i: `g${node.id}`, s: `${node.data.s};animation:${name} ${MOTION_MS}ms ease-out forwards;pointer-events:none` }
  ghosts = [...ghosts, ghost]
  wakeUp()
  setTimeout(() => {
    ghosts = ghosts.filter((g) => g !== ghost)
    wakeUp()
  }, MOTION_MS)
}

// 屏 ------------------------------------------------------------------------

export interface Screen { popped: boolean; paged: boolean; inline: boolean; motion: string }
export const screenOf = (node: Node): Screen => (node.own ||= { popped: false, paged: false, inline: false, motion: '' })
const screensOf = (stack: Node) => stack.children.filter((c) => c.tag === 'screen' && !screenOf(c).popped)

function covers(stack: Node): boolean | null {
  const { rect } = stack
  if (!rect || !(rect.width > 0 && rect.height > 0)) return null
  for (let n = stack.parent; n; n = n.parent) if (n.tag === 'modal' || n.tag === 'overlay') return false
  return Math.abs(rect.left) < 1 && Math.abs(rect.top) < 1 && Math.abs(rect.width - env.width) < 1 && Math.abs(rect.height - env.height) < 1
}

const fades = (screen: Node) => env.reduceMotion || screen.props.animation === 'fade'
export function transition(screen: Node, closing: boolean, ms: number) {
  emit(screen, 'onTransitionStart', { closing })
  setTimeout(() => batch(() => {
    emit(screen, 'onTransitionEnd', { closing })
    if (closing && screenOf(screen).popped) emit(screen, 'onDismiss')
  }), ms)
}
/** 在原处进入。 */
function enter(screen: Node) {
  const none = screen.props.animation === 'none'
  if (!none) {
    const own = screenOf(screen)
    own.motion = `;animation:${fades(screen) ? 'nsh-appear' : 'nsh-enter'} ${MOTION_MS}ms ease-out`
    touch(screen)
    setTimeout(() => {
      own.motion = ''
      if (screen.mounted) touch(screen)
    }, MOTION_MS + 50)
  }
  transition(screen, false, none ? 0 : MOTION_MS)
}

function setPaged(screen: Node, on: boolean) {
  const own = screenOf(screen)
  if (own.paged === on) return
  own.paged = on
  screen.away = on
  if (screen.mounted) touch(screen)
  if (screen.parent?.mounted) touchKids(screen.parent)
}

/** 该有的页面。同时定下各个栈在原处显示哪些屏。 */
function routes(): Node[] {
  const out: Node[] = [root]
  const over: [Node, number][] = []
  const rest: Node[] = []
  const groups = new Map<Node | null, Node[]>()
  for (const stack of stacks) {
    const owner = chainOf(stack.parent).find((n) => n.tag === 'screen') || null
    if (!groups.has(owner)) groups.set(owner, [])
    groups.get(owner).push(stack)
  }
  const visit = (owner: Node | null) => {
    for (const stack of groups.get(owner) || []) {
      const screens = screensOf(stack)
      const full = covers(stack)
      const before: Node[] = stack.own.screens
      const entered = before.length && screens.length > before.length ? screens.slice(before.length) : []
      // 没有显示的栈（没选中的标签页）留着原来的样子。
      if (full === null && before.length) continue
      stack.own.screens = screens
      screens.forEach((screen, i) => {
        const own = screenOf(screen)
        // 已经在原处显示过的不再搬走。
        const paged = i > 0 && full === true && !own.inline
        if (paged && out.length < MAX_PAGES) {
          setPaged(screen, true)
          out.push(screen)
        } else {
          setPaged(screen, false)
          if (paged) {
            warnOnce('pages', `页面栈已到 ${MAX_PAGES} 层，更深的屏在当前页面里切换`)
            screen.away = true
            rest.push(screen)
          } else own.inline = true
        }
        visit(screen)
      })
      if (full) over.push([stack, out.length])
      const last = screens[screens.length - 1]
      if (last && entered.includes(last) && !screenOf(last).paged && !rest.includes(last)) enter(last)
      const gone = before[before.length - 1]
      if (gone && gone !== last && !screens.includes(gone) && !screenOf(gone).paged && gone.data) {
        if (!deep.includes(gone) && !screenOf(gone).popped) transition(gone, true, MOTION_MS)
      }
      if (last !== gone) for (const screen of screens) touch(screen)
    }
  }
  visit(null)
  showDeep(rest)
  // 只有最上面那一页所属的栈，它上面的节点才跟着走；别的栈已经被盖住。
  lift(out.length > 1 || rest.length ? over.filter(([, end]) => end === out.length).map(([stack]) => stack) : [])
  return out
}

function showDeep(screens: Node[]) {
  const before = deep
  deep = screens
  for (const screen of screens) if (!screen.mounted) mount(screen)
  const top = screens[screens.length - 1]
  const old = before[before.length - 1]
  if (top && !before.includes(top)) enter(top)
  else if (old && old !== top && !screens.includes(old) && old.data) haunt(old, fades(old) ? 'nsh-vanish' : 'nsh-leave')
}

/** 栈后面、脱离文档流的兄弟（一直到根）画在栈的上面，也要跟过来。 */
function lift(over: Node[]) {
  const next: Node[] = []
  for (const stack of over) {
    for (let n = stack; n.parent; n = n.parent) {
      const siblings = n.parent.children
      if (n.parent.tag !== 'stack') {
        for (let i = siblings.indexOf(n) + 1; i < siblings.length; i++) {
          const node = siblings[i]
          const position = node.sheet?.position
          if (node.tag !== 'raw' && (lifted.includes(node) || (!node.away && (position === 'absolute' || position === 'fixed'))) && !next.includes(node)) next.push(node)
        }
      }
      if (n.parent.tag === 'screen' && screenOf(n.parent).paged) break
    }
  }
  const change = (node: Node, on: boolean) => {
    node.away = on
    if (node.mounted) touch(node)
    if (node.parent?.mounted) touchKids(node.parent)
  }
  for (const node of lifted) if (!next.includes(node) && node.parent) change(node, false)
  for (const node of next) if (!lifted.includes(node)) change(node, true)
  lifted = next
}

/** 每次提交前：定下浮层和栈。 */
beforeCommit.push(() => {
  if (!root) return
  wanted = stacks.size ? routes() : [root]
  if (!stacks.size && lifted.length) lift([])
  for (const screen of wanted) if (!screen.mounted) mount(screen)
})

/** 每次提交后：把变化告诉页面，再让微信的页面跟上。 */
export function syncPages() {
  const top = topPage()
  if (!top) return
  const next = [...lifted.filter((n) => n.mounted), ...deep, ...floating].map((n) => n.data).concat(ghosts)
  const data: Record<string, any> = {}
  if (next.length !== shown.length || next.some((d, i) => d !== shown[i])) {
    if (shown.length && next.length > shown.length && shown.every((d, i) => d === next[i])) for (let i = shown.length; i < next.length; i++) data[`o[${i}]`] = next[i]
    else data.o = next
    shown = next
  }
  const moves = movers.size > 0
  if (top.moves !== moves) data.m = top.moves = moves
  if (Object.keys(data).length) push(top.page, data)
  const { title, colors } = frontBar()
  const bar = `${title}|${colors}|${env.dark}`
  if (bar !== shownBar) topChanged()
  shownBar = bar
  reconcile()
}
let shownBar = ''
/** 用户看到的那一屏的 `title`，和标题栏的颜色 `[文字, 底色]`。 */
export function frontBar(): { title: string | null; colors: [string, string] | null } {
  let node = deep[deep.length - 1] || topPage()?.node
  let title: string | null = null
  let colors: [string, string] | null = null
  while (node) {
    if (node.props.title != null) title = String(node.props.title)
    if (node.props.barColors) colors = node.props.barColors
    const inside = [...stacks].filter((s) => s.own?.screens?.length && !screenOf(s.own.screens[s.own.screens.length - 1]).paged && s !== node && contains(node, s) && chainOf(s.parent).find((n) => n.tag === 'screen' || n === root) === node)
    node = inside[0]?.own.screens.slice(-1)[0]
  }
  return { title, colors }
}

export function attachPage(page: Page, id: number | null) {
  const node = id === null ? root : wanted.find((n) => n.id === id) || null
  const last = topPage()
  if (last) push(last.page, { o: [], dlg: null })
  pages.push({ page, node, moves: movers.size > 0 })
  push(page, { r: node?.data || null, o: shown, m: movers.size > 0 })
  topChanged()
  if (id === null) return
  if (step) step.opening = false
  stepped()
}

/** 页面关掉了。不是应用要求的，就是用户返回。 */
export function detachPage(page: Page) {
  const at = pages.findIndex((p) => p.page === page)
  if (at < 0) return
  const [{ node, closing }] = pages.splice(at, 1)
  const top = topPage()
  if (top) {
    top.moves = movers.size > 0
    push(top.page, { o: shown, m: top.moves })
  }
  topChanged()
  if (node === root) return
  if (closing || !node) return stepped()
  if (node.tag === 'screen' && !screenOf(node).popped && node.parent) back(node)
}

/** 最上面那个接得住「返回」的浮层。 */
export const topModal = () => floating.filter((n) => !n.props.closing && (n.tag === 'modal' || n.hears('onRequestClose'))).pop() || null

/** 用户从 `page` 返回：先问应用。 */
function back(page: Node) {
  batch(() => {
    // 这一页上还盖着超出上限的屏：退掉最上面那个，页面重新打开。
    const screen = deep[deep.length - 1] || page
    const modal = topModal()
    if (modal) {
      emit(modal, 'onRequestClose', { reason: 'cancel' })
      reconcileSoon()
    } else if (backHandler()) reconcileSoon()
    else pop(screen)
  })
}

/** 应用里的返回（`BackHandler`、返回键）：关弹层，或退一屏。 */
export function goBack(): boolean {
  const modal = topModal()
  if (modal) {
    batch(() => emit(modal, 'onRequestClose', { reason: 'cancel' }))
    return true
  }
  const open = [...stacks].filter((s) => s.rect && s.rect.width > 0 && screensOf(s).length > 1)
  const deepest = open.find((s) => !open.some((o) => o !== s && contains(s, o)))
  if (!deepest) return false
  const screens = screensOf(deepest)
  batch(() => pop(screens[screens.length - 1]))
  return true
}

/** 用户按了 Escape：和系统的返回一样，先问应用。 */
export function userBack() {
  if (topModal() || !backHandler()) goBack()
}

function pop(screen: Node) {
  emit(screen, 'onBackPress')
  if (screen.props.popOnBack === false) {
    reconcileSoon()
    return
  }
  const own = screenOf(screen)
  own.popped = true
  const paged = own.paged
  if (!paged && !deep.includes(screen)) haunt(screen, fades(screen) ? 'nsh-vanish' : 'nsh-leave')
  transition(screen, true, paged ? 0 : MOTION_MS)
  wakeUp()
}

function reconcileSoon() {
  popping = true
  setTimeout(() => {
    popping = false
    wakeUp()
    reconcile()
  }, 50)
}

/** 这一步做完了就看下一步。隔一会儿再切换：微信在动画里可能拒绝。 */
function stepped() {
  if (step && (!step.done || step.opening || pages.some((p) => p.closing))) return
  const last = step
  setTimeout(() => {
    if (step !== last) return
    step = null
    wakeUp()
    reconcile()
  }, 50)
}

/** 让微信的页面栈变成 `wanted`。一次一步，上一步完成再看下一步。 */
function reconcile() {
  if (step || !pages.length || popping) return
  const now = pages.map((p) => p.node)
  let common = 0
  while (common < now.length && now[common] === wanted[common]) common++
  if (common === now.length && common === wanted.length) return
  // 首页始终保留。
  common = Math.max(1, common)
  const next = wanted[common]
  const url = (node: Node) => `/pages/index/index?screen=${node.id}`
  if (now.length <= common && !next) return
  const own: Step = (step = { opening: !!next && now.length - common < 2, done: false })
  const options = {
    success() {
      own.done = true
      if (step === own) stepped()
    },
    // 打不开时（比如切到了后台）隔一会儿再试。
    fail(error: any) {
      console.warn(`[nsh] 页面没有切换：${error?.errMsg}`)
      setTimeout(() => {
        if (step !== own) return
        for (const entry of pages) entry.closing = false
        step = null
        wakeUp()
        reconcile()
      }, RETRY_MS)
    },
  }
  if (now.length > common) {
    const count = now.length - common
    for (const entry of pages.slice(common)) entry.closing = true
    if (next && count === 1) wx.redirectTo({ url: url(next), ...options })
    else wx.navigateBack({ delta: count, ...options })
    return
  }
  batch(() => transition(next, false, MOTION_MS))
  wx.navigateTo({ url: url(next), ...options })
}

export function resetPages() {
  pages.length = floating.length = 0
  stacks.clear()
  lifted = []
  deep = []
  ghosts = []
  shown = []
  wanted = []
  popping = false
  step = null
}
