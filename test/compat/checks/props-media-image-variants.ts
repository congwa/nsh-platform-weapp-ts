// 打包后的图片换了文件名：按文件的大小看是哪一份。

import type { Check } from '../steps.ts'

const SIZES: Record<string, number> = { 'flag.png': 73, 'flag@2x.png': 74, 'flag@3x.png': 76 }
const shows = (id: string, file: string): Check => async (t) => {
  const size = `[...compat.elementOf(compat.view('id:${id}')).querySelectorAll('img[src^="/file/"]')].map((el) => { const x = new XMLHttpRequest(); x.open('GET', el.src, false); x.overrideMimeType('text/plain; charset=x-user-defined'); x.send(); return x.responseText.length })`
  return t.until(`${size}.includes(${SIZES[file]})`, `图片不是 ${file}`)
}

export default {
  // 官方从 1 倍屏开始，这里的页面是 2 倍的。
  'prop id:flag src asset:/images/flag.png': async (t, line) => (await t.as('pixelratio 1')) || shows('flag', 'flag.png')(t, line),
  'prop id:remote placeholder asset:/images/flag.png': shows('remote', 'flag.png'),
  'prop id:flag src asset:/images/flag@3x.png': shows('flag', 'flag@3x.png'),
  'prop id:remote placeholder asset:/images/flag@3x.png': shows('remote', 'flag@3x.png'),
  'prop id:flag src asset:/images/flag@2x.png': shows('flag', 'flag@2x.png'),
  'prop id:remote placeholder asset:/images/flag@2x.png': shows('remote', 'flag@2x.png'),
  'prop id:flag src asset:/images/flag.png #2': shows('flag', 'flag.png'),
}
