// SVG 要按颜色改写，放进页面的是 data 网址：看里面的内容是哪一张。

import type { Check } from '../steps.ts'

const holds = (id: string, mark: string): Check => (t) => t.until(`atob(compat.elementOf(compat.view('id:${id}')).querySelector('img').src.split(',')[1]).includes('${mark}')`, `图片不是 ${mark} 那一张`)

export default {
  'prop id:sized src asset:/svg/badge.svg': holds('sized', '#0969da'),
  'prop id:view-box src asset:/svg/star.svg': holds('view-box', 'M12 2l3.09'),
  'prop id:one-side src asset:/svg/mark.svg': holds('one-side', '#cf222e'),
}
