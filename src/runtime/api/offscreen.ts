// `OffscreenCanvas`：微信的离屏画布，画好后导出图片。

import { base64Decode } from '../realm/encoding.ts'
import { Blob } from '../realm/fetch.ts'
import { createPainter, createPictures } from './painter.ts'

export class CanvasRenderingContext2D {}
export class CanvasGradient {}

export class OffscreenCanvas {
  readonly width: number
  readonly height: number
  private canvas: any
  private painter: any = null
  constructor(width: number, height: number) {
    this.width = Math.max(1, Math.trunc(width))
    this.height = Math.max(1, Math.trunc(height))
    this.canvas = wx.createOffscreenCanvas({ type: '2d', width: this.width, height: this.height })
  }
  getContext(id: string): any {
    if (id !== '2d') return null
    return (this.painter ||= createPainter(this.canvas, 1, createPictures(this.canvas, () => {}), () => '#000000'))
  }
  async convertToBlob({ type = 'image/png', quality }: any = {}) {
    const url: string = this.canvas.toDataURL(type, quality)
    return new Blob([base64Decode(url.slice(url.indexOf(',') + 1))], { type })
  }
}
