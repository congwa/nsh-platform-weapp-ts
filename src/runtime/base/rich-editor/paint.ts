import { formatColor, parseColor, withAlpha } from '../../style/color.ts'

export const colorAlpha = (color: any, by: number) => formatColor(withAlpha(parseColor(String(color)) || [0, 0, 0, 0], by))
