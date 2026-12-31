// `nsh` 里的元素组件。

import { effect, renderEffect, untracked } from '../core/reactive.ts'
import { Node } from '../core/node.ts'
import { element, insert, prop, spread } from '../core/rt.ts'
import { warnOnce } from '../core/tree.ts'
import { ImageApi } from '../services/device.ts'

const tag = (name: string, empty = false) => (props: any): Node => {
  const node = element(name)
  spread(node, props)
  if (!empty && props && 'children' in props) insert(node, () => props.children)
  return node
}

export const View = tag('view')
export const Text = tag('text')
export const Scroll = tag('scroll')
export const Overlay = tag('overlay')
export const Canvas = tag('canvas')
export const Video = tag('video', true)
export const Image = Object.assign((props: any) => tag('image')(props), ImageApi)
const no = () => Promise.resolve(false)
export const WebView = Object.assign(tag('webview', true), { available: no, inputAvailable: no, evaluateAvailable: no })

/** 着色器：微信没有接口。效果类的照常显示里面的内容。 */
const shader = (name: string) => (props: any) => {
  warnOnce('shader', `小程序平台不支持着色器：<${name}> 只显示里面的内容`)
  return tag('view')(props)
}
export const Shader = shader('Shader')
export const ShaderEffect = shader('ShaderEffect')
export const ShaderTransition = shader('ShaderTransition')
export const ScreenEffect = (_props: any): any => null
export const ScreenTransition = (_props: any): any => null

/** 登记在 weapp.json `components` 里的小程序组件。 */
export function nativeComponent(name: string, spec: { props: readonly string[]; events?: readonly string[] }) {
  const own = new Set<string>(spec?.props || [])
  return (props: any): Node => {
    const node = element('native')
    node.props.name = name
    spread(node, props, Object.fromEntries([...own].map((key) => [key, 1])))
    renderEffect(() => {
      const given: Record<string, any> = {}
      for (const key of own) if (props[key] !== undefined) given[key] = props[key]
      prop(node, 'props', given)
    })
    return node
  }
}
/** 样式和子节点照常显示；应用可以在 `onError` 里换成别的内容。 */
export function gpuView(name: string, spec?: { props?: readonly string[]; events?: readonly string[] }) {
  const heard = (spec?.events || []).map((event) => `on${event[0].toUpperCase()}${event.slice(1)}`)
  const own = Object.fromEntries([...(spec?.props || []), ...heard, 'children'].map((key) => [key, 1]))
  return (props: any): Node => {
    warnOnce('gpuView', `小程序平台没有 GPU 视图：${name} 不会画出来`)
    const node = element('view')
    spread(node, props, { ...own, onError: 1 })
    if (props && 'children' in props) insert(node, () => props.children)
    // 渲染器自己也叫 `onError` 的，不归这里管。
    let told = !!own.onError
    effect(() => {
      const onError = told ? null : props?.onError
      if (typeof onError !== 'function') return
      told = true
      untracked(() => onError({ message: `No GPU renderer is registered as \`${name}\`` }))
    })
    return node
  }
}
/** `found` 由打包时写进来（`cli/bundle.ts`）：官方自带的模块能按名字取到。 */
export function nativeModule(specifier: string, found?: object): any {
  if (found) return found
  throw Object.assign(new ReferenceError(`小程序平台没有原生模块 ${specifier}：用 nsh/host 调用微信接口`), { code: 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM' })
}
