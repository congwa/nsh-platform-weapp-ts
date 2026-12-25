// `nsh/mobile`。

import { computed } from '../core/reactive.ts'
import { h } from '../core/rt.ts'
import { safeArea } from '../core/env.ts'
import { goBack, setBackHandler } from '../services/pages.ts'
import { svgData } from '../services/assets.ts'

export { AppSettings, Haptics } from '../services/device.ts'
export const isAvailable = true

const listeners: (() => boolean | void)[] = []
setBackHandler(() => [...listeners].reverse().some((fn) => fn() === true))
export const BackHandler = {
  /** 没有返回手势的进度。 */
  on(event: string, fn: any) {
    if (event !== 'press') return () => {}
    listeners.push(fn)
    return () => void listeners.splice(listeners.indexOf(fn) >>> 0, 1)
  },
  exitApp: () => wx.exitMiniProgram?.({ fail() {} }),
  goBack,
}

export const Icon = (props: any) => ({ svg: props.svg, symbol: props.symbol })

export function TabBar(props: any) {
  const icon = (item: any, selected: boolean) => {
    const given = (selected && item.selectedIcon) || item.icon
    if (!given) return null
    if (typeof given === 'string') return h('image', { src: given, style: { width: 24, height: 24 } })
    if (given.svg) return h('image', { src: svgData(given.svg), style: { width: 24, height: 24 } })
    return given.symbol ? null : given
  }
  return h(
    'view',
    { class: () => props.class, style: () => [{ flexDirection: 'row', paddingBottom: safeArea().bottom, borderTopWidth: 0.5, borderColor: 'rgba(128,128,128,0.35)', display: props.hidden ? 'none' : 'flex' }, props.style], role: 'tablist' },
    computed(() =>
      (props.items || []).map((item: any, index: number) => {
        const on = () => (props.selectedIndex ?? 0) === index
        return h(
          'view',
          { style: { flex: 1, height: 49, alignItems: 'center', justifyContent: 'center', gap: 2 }, role: 'tab', accessibilityState: () => ({ selected: on() }), onPress: () => props.onChange?.({ index }) },
          () => icon(item, on()),
          () => (props.labelVisibility === 'hidden' ? null : h('text', { style: () => ({ fontSize: 10, color: on() ? '#0a84ff' : '#8e8e93' }) }, item.title)),
          () => (item.badge ? h('view', { style: { position: 'absolute', top: 3, left: '55%', minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: '#ff3b30', alignItems: 'center', justifyContent: 'center' } }, h('text', { style: { fontSize: 11, color: '#ffffff' } }, item.badge)) : null),
        )
      }),
    ),
  )
}

/** 跟着键盘的工具条：微信只能让输入框自带完成按钮。 */
export const InputAccessoryView = (_props: any): any => null
