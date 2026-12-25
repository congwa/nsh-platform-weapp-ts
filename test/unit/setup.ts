// 单元测试没有小程序环境：`wx` 的接口都调用得到，什么也不做。
// 画布会量字：英文半个字号宽，汉字一个字号宽。
const context = {
  font: '16px',
  measureText(text: string) {
    const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 16)
    let units = 0
    for (const char of text) units += char.codePointAt(0)! > 0x2e7f ? 1 : 0.5
    return { width: units * size }
  },
}
const canvas = { getContext: () => context, width: 0, height: 0 }
const nothing = () => new Proxy({}, { get: () => () => ({}) })
;(globalThis as any).wx = new Proxy({}, { get: (_, key) => (key === 'env' ? { USER_DATA_PATH: '' } : key === 'createOffscreenCanvas' ? () => canvas : nothing) })
