// `alert`、`actionSheet`、`prompt`：系统能表示的用系统的，其余画在页面上（`src/shell/pages/index`）。

import { env, push } from '../core/tree.ts'
import { promisify } from './config.ts'
import { onTopChanged, topPage } from './pages.ts'
import { showTitle } from './host.ts'

export interface Button { label: string; style?: 'default' | 'cancel' | 'destructive' | string }
export interface Request { title?: string; message?: string; buttons: Button[]; cancelable?: boolean; sheet?: boolean; input?: string | null; placeholder?: string; selectAll?: boolean; required?: boolean }
/** `index` 是 -1 时没有按任何按钮。 */
export interface Answer { index: number; value?: string }

interface Open { data: any; cancelable: boolean; close(answer: Answer | null): void }
const open: Open[] = []
const show = () => {
  const top = topPage()
  if (top) push(top.page, { dlg: open[0]?.data || null })
}
onTopChanged(() => {
  showTitle()
  if (open.length) show()
})

let serial = 0
const DANGER = '#e5484d'

export function showDialog(request: Request): { answer: Promise<Answer>; close(): void } {
  const { title = '', message = '', buttons, cancelable = true, sheet = false, input = null, placeholder = '', selectAll = false, required = false } = request
  const styleOf = (i: number) => buttons[i]?.style || 'default'
  const cancel = buttons.findIndex((_, i) => styleOf(i) === 'cancel')
  if (sheet && input === null && !(title && message)) {
    const items = buttons.map((b, i) => ({ label: b.label, i })).filter((x) => x.i !== cancel)
    if (items.length && items.length <= 6) {
      const danger = items.length === 1 && styleOf(items[0].i) === 'destructive'
      const answer = promisify('showActionSheet', { ...(title || message ? { alertText: title || message } : {}), itemList: items.map((x) => x.label), itemColor: danger ? DANGER : '#000000' }).then(
        ({ tapIndex }) => ({ index: items[tapIndex].i }),
        () => ({ index: cancel }),
      )
      return { answer, close() {} }
    }
  }
  const short = buttons.every((b) => [...b.label].length <= 4)
  if (!sheet && input === null && buttons.length <= 2 && short && (buttons.length < 2 || cancel >= 0)) {
    const confirm = buttons.findIndex((_, i) => i !== cancel)
    const both = cancel >= 0 && confirm >= 0
    const answer = promisify('showModal', {
      title, content: message, showCancel: both, ...(both ? { cancelText: buttons[cancel].label } : {}),
      confirmText: buttons[confirm >= 0 ? confirm : cancel]?.label || '确定', confirmColor: styleOf(confirm) === 'destructive' ? DANGER : '#576b95',
    }).then(
      (r) => ({ index: r.confirm ? (confirm >= 0 ? confirm : cancel) : cancel }),
      () => ({ index: cancel }),
    )
    return { answer, close() {} }
  }
  let close: () => void
  const answer = new Promise<Answer>((resolve) => {
    const entry: Open = {
      cancelable,
      data: {
        id: ++serial, title, message, sheet, dark: env.dark, buttons: buttons.map((b, i) => ({ label: b.label, style: styleOf(i), i })).filter((b) => !(sheet && b.i === cancel)),
        cancel: sheet && cancel >= 0 ? buttons[cancel].label : '', cancelIndex: cancel, input, placeholder, selectAll, required,
      },
      close(result) {
        const at = open.indexOf(entry)
        if (at < 0) return
        open.splice(at, 1)
        show()
        resolve(result || { index: -1 })
      },
    }
    close = () => entry.close(null)
    open.push(entry)
    show()
  })
  return { answer, close: () => close() }
}

/** 页面上的对话框被点了。`index` 为 null 时是点了遮罩。返回有没有关掉。 */
export function answerDialog(index: number | null, value?: string): boolean {
  const top = open[0]
  if (!top) return false
  if (index === null) {
    if (!top.cancelable) return false
    top.close(null)
  } else top.close({ index, value })
  return true
}
/** 键盘：Escape 是取消，回车是第一个不是取消的按钮。对话框开着时别的键都到不了下面。 */
export function dialogKey(stroke: string): boolean {
  const top = open[0]
  if (!top) return false
  const { cancelIndex, buttons, required } = top.data
  if (stroke === 'escape') top.cancelable || cancelIndex < 0 ? answerDialog(null) : answerDialog(cancelIndex)
  else if (stroke === 'enter' && !top.data.sheet && !required) {
    const button = buttons.find((b: any) => b.i !== cancelIndex)
    if (button) answerDialog(button.i, top.data.input ?? undefined)
  }
  return true
}
export const resetDialogs = () => void (open.length = 0)
