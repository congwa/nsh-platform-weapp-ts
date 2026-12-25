// `keymap`：小程序收不到按键。保留登记和显示用的接口，应用里共用的代码不用改。

const actions = new Map<string, string[]>()
const isApple = () => /ios|mac|devtools/i.test(wx.getDeviceInfo?.().platform || '')
const MODIFIERS: [string[], string, string][] = [[['ctrl', 'control'], '⌃', 'Ctrl+'], [['alt', 'option'], '⌥', 'Alt+'], [['shift'], '⇧', 'Shift+'], [['cmd', 'meta', 'super'], '⌘', 'Meta+']]
/** 苹果的写法、别处的写法。 */
const KEYS: Record<string, [string, string]> = { space: ['Space', 'Space'], enter: ['↩', 'Enter'], escape: ['⎋', 'Esc'], tab: ['⇥', 'Tab'], backspace: ['⌫', 'Backspace'], delete: ['⌦', 'Del'], up: ['↑', '↑'], down: ['↓', '↓'], left: ['←', '←'], right: ['→', '→'], home: ['↖', 'Home'], end: ['↘', 'End'], pageup: ['⇞', 'PgUp'], pagedown: ['⇟', 'PgDn'] }

/** `mod+shift+k` → 苹果设备上 `⇧⌘K`，别处 `Ctrl+Shift+K`。 */
export function shortcutLabel(keystroke: string): string {
  const apple = isApple()
  return String(keystroke).split(' ').map((chord) => {
    const parts = chord.split(/[+-](?=.)/)
    const key = parts.pop()
    const held = new Set(parts.map((p) => p.toLowerCase()).map((p) => (p === 'mod' ? (apple ? 'cmd' : 'ctrl') : p)))
    const named = KEYS[key.toLowerCase()]
    return MODIFIERS.filter(([names]) => names.some((n) => held.has(n))).map(([, glyph, name]) => (apple ? glyph : name)).join('') + (named ? named[apple ? 0 : 1] : key.length === 1 || /^f\d+$/i.test(key) ? key.toUpperCase() : key)
  }).join(' ')
}

const add = (keystroke: string, action: any) => {
  const name = Array.isArray(action) ? action[0] : action
  if (typeof name !== 'string') return
  const list = actions.get(name) || []
  if (!list.includes(keystroke)) actions.set(name, [...list, keystroke])
}
export const keymap = {
  bind(keystroke: any, action?: any): any {
    if (typeof action === 'string') return add(keystroke, action)
    return () => {}
  },
  load(table: any) {
    const sections = typeof table === 'string' ? JSON.parse(table) : table
    for (const section of sections || []) for (const [keystroke, action] of Object.entries(section.bindings || {})) add(keystroke, action)
  },
  onAction: () => () => {},
  keystrokesFor: (name: string) => actions.get(name) || [],
  label: shortcutLabel,
}
