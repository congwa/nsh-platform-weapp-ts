// `nsh/mobile`。

import { computed } from '../core/reactive.ts'
import { h } from '../core/rt.ts'
import { safeArea } from '../core/env.ts'
import { warnOnce } from '../core/tree.ts'
import { host } from '../base/parts.ts'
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
  const tint = (selected: boolean) => (selected ? props.style?.accentColor ?? '#0a84ff' : '#8e8e93')
  const icon = (item: any, selected: boolean) => {
    const drawn = (x: any) => x && (typeof x === 'string' ? x.includes('/') && x : (x.svg || !x.symbol) && x)
    const given = (selected && drawn(item.selectedIcon)) || drawn(item.icon)
    if (!given) {
      if (item.icon) warnOnce('tab-symbol', 'TabBar：小程序里没有系统图标，`icon` 要给 `<Icon svg={…} />`')
      return null
    }
    const { svg } = given
    if (svg) return h('image', { src: svgData(svg), style: () => ({ width: 24, height: 24, tintColor: tint(selected) }) })
    return typeof given === 'string' ? h('image', { src: given, style: { width: 24, height: 24 } }) : given
  }
  return host(
    props,
    { role: 'tablist', __base: () => ({ flexDirection: 'row', paddingBottom: safeArea().bottom, borderTopWidth: 0.5, borderColor: 'rgba(128,128,128,0.35)', display: props.hidden ? 'none' : 'flex' }) },
    computed(() =>
      (props.items || []).map((item: any, index: number) => {
        const on = () => (props.selectedIndex ?? 0) === index
        return h(
          'view',
          { style: { flex: 1, height: 49, alignItems: 'center', justifyContent: 'center', gap: 2 }, role: 'tab', accessibilityLabel: [item.title, item.badge].filter(Boolean).join('，'), accessibilityState: () => ({ selected: on() }), onPress: () => props.onChange?.({ index }) },
          () => icon(item, on()),
          () => (props.labelVisibility === 'hidden' ? null : h('text', { style: () => ({ fontSize: 10, color: tint(on()) }) }, item.title)),
          () => (item.badge === '' ? h('view', { style: { position: 'absolute', top: 5, left: '58%', width: 6, height: 6, borderRadius: 3, backgroundColor: '#ff3b30' } }) : item.badge ? h('view', { style: { position: 'absolute', top: 3, left: '55%', minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: '#ff3b30', alignItems: 'center', justifyContent: 'center' } }, h('text', { style: { fontSize: 11, color: '#ffffff' } }, item.badge)) : null),
        )
      }),
    ),
  )
}

/** 跟着键盘的工具条：微信只能让输入框自带完成按钮。 */
export const InputAccessoryView = (_props: any): any => null
