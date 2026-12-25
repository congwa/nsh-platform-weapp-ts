// 量一行文字多宽。

let context: any
export function textWidth(text: string, font: { fontSize: number; fontFamily?: string | null; fontWeight?: any }): number {
  if (context === undefined) {
    try {
      context = wx.createOffscreenCanvas({ type: '2d', width: 1, height: 1 }).getContext('2d') || null
    } catch {
      context = null
    }
  }
  if (context) {
    context.font = `${font.fontWeight ? `${font.fontWeight} ` : ''}${font.fontSize}px ${font.fontFamily || 'system-ui, -apple-system, sans-serif'}`
    const { width } = context.measureText(text)
    if (width > 0 || !text) return width
  }
  // 没有画布时按字形估计：汉字一个字号宽，别的大约半个。
  let units = 0
  for (const c of text) units += /[\u1100-\uFFDC]|[\u{1F000}-\u{1FFFF}]/u.test(c) ? 1 : /[iljtfr.,:;'|! ]/.test(c) ? 0.3 : /[A-ZmwMW%@]/.test(c) ? 0.72 : 0.55
  return units * font.fontSize
}
