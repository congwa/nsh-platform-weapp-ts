// `TextView` 的 `selectable` 写在里面的文字上。

import { instead } from '../steps.ts'

export default instead({ 'prop id:own selectableView true': 'style text:"Own selection" userSelect text' })
