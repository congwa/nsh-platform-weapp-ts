// `nsh`、`nsh/desktop`、`nsh/mobile` 的接口：挂在一棵真的树上，视图层是假的。
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import './setup.ts'
import { gpuView, Video } from '../../src/runtime/api/components.ts'
import { currentWindow, Window } from '../../src/runtime/api/desktop.ts'
import { keymap } from '../../src/runtime/api/keymap.ts'
import { Icon } from '../../src/runtime/api/mobile.ts'
import { Path2D } from '../../src/runtime/api/painter.ts'
import { Node } from '../../src/runtime/core/node.ts'
import { computed, effect, root as ownerRoot, signal } from '../../src/runtime/core/reactive.ts'
import { each, h, insert } from '../../src/runtime/core/rt.ts'
import { commit, islands, mount, onWake, resetTree, setRoot, env } from '../../src/runtime/core/tree.ts'
import { images, variantOf } from '../../src/runtime/elements/image.ts'
import '../../src/runtime/elements/view.ts'
import { dispatchTouch, holds, resetResponder, type Phase } from '../../src/runtime/input/responder.ts'
import { config } from '../../src/runtime/services/config.ts'
import { toCss } from '../../src/runtime/style/css.ts'

let page: Node
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const words = (node: Node): string => (node.tag === 'raw' ? node.props.text : node.children.map(words).join(''))
onWake(() => queueMicrotask(commit))
beforeEach(async () => {
  await settle()
  resetTree()
  resetResponder()
  page = new Node('view')
  setRoot(page)
  islands.set(page.id, { setData: (_, done) => done?.() })
  mount(page)
})

test('keymap：`scope: "window"` 只能写在 <Window> 里面', async () => {
  const bind = () => keymap.bind('space', () => {}, { scope: 'window' })
  assert.throws(bind, TypeError)
  assert.throws(() => keymap.bind('space', () => {}, { scope: 'page' }), TypeError)
  assert.throws(() => keymap.bind('space', () => {}, { overFocused: 'mouse' }), TypeError)
  const open = signal(true)
  const log: string[] = []
  const Child = () => {
    bind()
    effect(() => {
      bind()
      log.push('effect')
    })
    return h('view')
  }
  ownerRoot(() => {
    assert.throws(bind, TypeError)
    keymap.bind('mod+a', () => {}, { scope: 'app' })
    insert(page, Window({
      id: 'main',
      get open() { return open() },
      get children() {
        return [Child(), () => {
          bind()
          log.push('child')
          return h('view')
        }]
      },
    }))
  })
  await settle()
  assert.deepEqual(log.sort(), ['child', 'effect'])
  assert.equal(page.children.length, 2)
  open.set(false)
  await settle()
  assert.equal(page.children.length, 0)
  open.set(true)
  await settle()
  assert.equal(page.children.length, 2)
})

test('gpuView：样式和子节点照常，`onError` 说一次；渲染器自己的同名属性和事件不碰', async () => {
  const seen: string[] = []
  const speed = signal(1)
  const onError = (e: any) => seen.push(e.message)
  ownerRoot(() => {
    const Scene = gpuView('test/missing', { props: ['speed'], events: ['pick'] })
    insert(page, Scene({ get speed() { return speed() }, class: 'h-10', onError, onPick() {}, children: 'x' }))
    for (const name of ['error', 'Error']) insert(page, gpuView('scene', { props: [], events: [name] })({ onError }))
    insert(page, gpuView('scene', { props: ['onError'] })({ onError: 'retry' }))
  })
  await settle()
  speed.set(2)
  await settle()
  assert.deepEqual(seen, ['No GPU renderer is registered as `test/missing`'])
  const [view] = page.children
  assert.deepEqual([view.sheet.height, view.props.speed, view.handlers.has('onError'), words(view)], [40, undefined, false, 'x'])
})

test('子节点：对象和 symbol 不显示，不报错', async () => {
  ownerRoot(() => insert(page, ['甲', { a: 1 }, Icon({ svg: '<svg/>' }), Symbol('s'), new Date(0), () => new Map(), 3, null, true]))
  await settle()
  assert.equal(words(page), '甲3')
  assert.equal(Video({ children: 'x' }).children.length, 0)
})

const touch = (phase: Phase, path: Node[], x = 0) => dispatchTouch(phase, [{ id: 1, path, pageX: x, pageY: 0, pressure: 1, changed: true }], x)
test('手势：拿着手势的一行被去掉时，等改动做完再告诉它一次', async () => {
  const list = signal(['a', 'b', 'c'])
  const other = signal(0)
  const log: string[] = []
  let runs = 0
  const shown = computed(() => (runs++, list().length))
  let at: any
  const row = (name: string) => h('view', {
    onStartShouldSetResponder: () => name === 'a',
    onResponderMove: () => log.push('move'),
    onResponderRelease: () => log.push('release'),
    onTouchMove: () => log.push(`touch ${name}`),
    onResponderTerminate(e: any) {
      other()
      at = [e.pageX, e.touches.length, e.changedTouches.length]
      log.push(`terminate ${shown()}`)
      list.set([...list(), 'd'])
    },
  }, name)
  ownerRoot(() => insert(page, each(list, (item: any) => row(item()), (item: string) => item)))
  await settle()
  const [a] = page.children
  touch('start', [a, page])
  touch('move', [a, page], 5)
  assert.ok(holds(a))
  list.set(['b', 'c'])
  await settle()
  assert.ok(!holds(a))
  // 手指还没抬起：去掉的那一行不再收到什么。
  touch('move', [a, page], 9)
  touch('end', [a, page], 9)
  await settle()
  assert.deepEqual(log, ['touch a', 'move', 'terminate 2'])
  assert.deepEqual(at, [5, 0, 1])
  assert.equal(words(page), 'bcd')
  const before = runs
  other.set(1)
  assert.equal(runs, before)
})

test('Path2D：可以接上自己，长到上限时报错，原来的不变', () => {
  const path: any = new Path2D('M0 0L1 1')
  path.addPath(path)
  assert.equal(path.commands.length, 4)
  assert.throws(() => { for (;;) path.addPath(path) }, RangeError)
  assert.equal(path.commands.length, 2 ** 20)
})

test('样式：没写颜色的轮廓用文字的颜色', () => {
  assert.match(toCss({ outlineWidth: 2 } as any, env), /outline-color:currentcolor/)
  assert.doesNotMatch(toCss({ outlineWidth: 2, outlineColor: 'red' } as any, env), /currentcolor/)
})

test('keymap：系统自己要用的按键在手机上也不让绑', () => {
  assert.throws(() => keymap.bind('alt+f4', () => {}), /系统自己要用/)
})

test('currentWindow：在组件外调用报错', () => {
  assert.throws(() => currentWindow(), (error: any) => error instanceof Error && !('code' in error))
})

test('图片：按屏幕的像素比选 @2x、@3x，大小用源里写的', async () => {
  const flag = { url: 'asset:/images/flag.png', size: { width: 4, height: 3 }, scales: [1, 2, 3] }
  assert.deepEqual([1, 1.5, 2, 3, 4].map((ratio) => variantOf(flag, ratio)), ['', '@2x', '@2x', '@3x', '@3x'].map((at) => `asset:/images/flag${at}.png`))
  assert.equal(variantOf({ url: 'asset:/x.y/b', scales: [1, 2] }, 2), 'asset:/x.y/b@2x')
  for (const src of ['asset:/a.png', { url: 'asset:/a.png' }, { ...flag, url: 'https://a.b/c.png' }]) assert.equal(variantOf(src, 3), typeof src === 'string' ? src : src.url)
  config.assets = Object.fromEntries(['', '@2x', '@3x'].map((at) => [`images/flag${at}.png`, { path: `/assets/flag${at}.png` }]))
  env.pixelRatio = 2
  try {
    const node = h('image', { src: flag })
    insert(page, node)
    await settle()
    assert.equal(node.data.m.u, '/assets/flag@2x.png')
    images.loaded(node, { width: 8, height: 6 })
    await settle()
    assert.match(node.data.s, /width:4px/)
  } finally {
    env.pixelRatio = 1
    config.assets = {}
  }
})
