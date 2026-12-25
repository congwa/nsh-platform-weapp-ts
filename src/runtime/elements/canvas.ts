// `canvas`：微信的 `<canvas type="2d">`，大小定下后画，用到的信号和动画值变了就重画。

import { cleanup, renderEffect, root as ownerRoot, runWithOwner, signal, untracked } from '../core/reactive.ts'
import { defineElement, type Node } from '../core/node.ts'
import { inheritedColor, locateHost, type Host } from '../core/tree.ts'
import { pixelRatio } from '../core/env.ts'
import { createPainter, createPictures, subscribe, type Pictures } from '../api/painter.ts'
import type { AnimatedNode } from '../motion/animated.ts'
import { common } from './view.ts'

interface Drawing { stop: () => void; host: Host | null; canvas: any; pictures: Pictures; bump(): void; inherits: true }

function start(node: Node) {
  const { rect } = node
  const host = locateHost(node)
  if (!host || !rect || !(rect.width > 0 && rect.height > 0)) return
  wx.createSelectorQuery().in(host).select(`#c${node.id}`).node().exec((found: any[]) => {
    const canvas = found?.[0]?.node
    if (!canvas || !node.mounted) return
    const own: Drawing = node.own
    own.host = host
    if (own.canvas !== canvas) {
      own.canvas = canvas
      own.pictures = createPictures(canvas, () => own.bump())
      own.stop()
      if (node.owner?.disposed) return
      runWithOwner(node.owner, () => {
        ownerRoot((dispose) => {
          own.stop = dispose
          loop(node, own)
        })
        // 归属释放后，节点可能还在播放离场动画，不能再画。
        cleanup(own.stop)
      })
    } else own.bump()
  })
}

function loop(node: Node, own: Drawing) {
  const version = signal(0)
  let queued = false
  const redraw = () => {
    if (queued) return
    queued = true
    setTimeout(() => {
      queued = false
      if (node.mounted) version.update((n) => n + 1)
    }, 16)
  }
  own.bump = redraw
  let unhear: (() => void)[] = []
  const quiet = () => {
    for (const stop of unhear) stop()
    unhear = []
  }
  cleanup(quiet)
  renderEffect(() => {
    version()
    const { rect } = node
    const draw = node.props.draw
    if (!rect || typeof draw !== 'function') return
    const ratio = untracked(pixelRatio)
    const [w, h] = [Math.max(1, Math.round(rect.width * ratio)), Math.max(1, Math.round(rect.height * ratio))]
    // 设大小会清空画布。
    own.canvas.width = w
    own.canvas.height = h
    const heard = new Set<AnimatedNode>()
    draw(createPainter(own.canvas, ratio, own.pictures, () => inheritedColor(node), heard), { width: rect.width, height: rect.height })
    quiet()
    unhear = [...heard].map((value) => subscribe(value, redraw))
  })
}

defineElement('canvas', {
  kind: 'c',
  describe(node, out) {
    node.own ||= { stop() {}, host: null, canvas: null, pictures: null, bump() {}, inherits: true }
    common(node, out)
    // 文字颜色变了，`currentColor` 要重画。
    if (node.mounted) node.own.bump()
  },
  prop(node, name) {
    if (name !== 'draw') return
    node.own?.bump()
    return true
  },
  measured: start,
  // 量到大小时画布可能还没有准备好；浮层跟着换页后，画布是另一页的。
  placed: (node) => void ((node.own.canvas && node.own.host === locateHost(node)) || start(node)),
  detach(node) {
    node.own.stop()
    node.own.canvas = null
  },
})
