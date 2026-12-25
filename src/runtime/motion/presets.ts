// 现成的动作。数值取自 nsh 的 `animation/motion.rs`。

import type { EasingValue } from './easing.ts'

const OUT_EXPO = [0.16, 1, 0.3, 1]
const IN_QUART = [0.5, 0, 0.75, 0]
const OUT_BACK = [0.34, 1.56, 0.64, 1]
const IN_OUT_SINE = [0.37, 0, 0.63, 1]

type Tracks = Record<string, [number, number][]>
const preset = (kind: string, duration: number, easing: EasingValue, tracks: Tracks, endless = false, direction = 'normal') => ({
  kind,
  duration,
  easing,
  iterations: endless ? ('infinite' as const) : 1,
  direction,
  keyframes: Object.fromEntries(Object.entries(tracks).map(([channel, frames]) => [channel, frames.map(([offset, value]) => ({ offset, value }))])),
})

// 官方按名字排序，应用会遍历它。
export const motions = {
  bob: preset('loop', 1000, 'linear', { translateY: [[0, 0], [0.5, -12], [1, 0]] }, true),
  bounceIn: preset('enter', 650, [0.215, 0.61, 0.355, 1], { opacity: [[0, 0], [0.6, 1], [1, 1]], scale: [[0, 0.3], [0.2, 1.1], [0.4, 0.9], [0.6, 1.03], [0.8, 0.97], [1, 1]] }),
  breathe: preset('loop', 1800, IN_OUT_SINE, { scale: [[0, 1], [1, 1.05]], opacity: [[0, 1], [1, 0.8]] }, true, 'alternate'),
  fadeIn: preset('enter', 300, 'easeOut', { opacity: [[0, 0], [1, 1]] }),
  fadeInDown: preset('enter', 450, OUT_EXPO, { opacity: [[0, 0], [1, 1]], translateY: [[0, -24], [1, 0]] }),
  fadeInLeft: preset('enter', 450, OUT_EXPO, { opacity: [[0, 0], [1, 1]], translateX: [[0, -24], [1, 0]] }),
  fadeInRight: preset('enter', 450, OUT_EXPO, { opacity: [[0, 0], [1, 1]], translateX: [[0, 24], [1, 0]] }),
  fadeInUp: preset('enter', 450, OUT_EXPO, { opacity: [[0, 0], [1, 1]], translateY: [[0, 24], [1, 0]] }),
  fadeOut: preset('exit', 250, 'easeIn', { opacity: [[0, 1], [1, 0]] }),
  fadeOutDown: preset('exit', 300, IN_QUART, { opacity: [[0, 1], [1, 0]], translateY: [[0, 0], [1, 24]] }),
  fadeOutLeft: preset('exit', 300, IN_QUART, { opacity: [[0, 1], [1, 0]], translateX: [[0, 0], [1, -24]] }),
  fadeOutRight: preset('exit', 300, IN_QUART, { opacity: [[0, 1], [1, 0]], translateX: [[0, 0], [1, 24]] }),
  fadeOutUp: preset('exit', 300, IN_QUART, { opacity: [[0, 1], [1, 0]], translateY: [[0, 0], [1, -24]] }),
  flash: preset('attention', 800, 'linear', { opacity: [[0, 1], [0.25, 0], [0.5, 1], [0.75, 0], [1, 1]] }),
  flipInX: preset('enter', 600, 'easeOut', { opacity: [[0, 0], [0.6, 1], [1, 1]], rotateX: [[0, 90], [0.4, -20], [0.6, 10], [0.8, -5], [1, 0]] }),
  flipInY: preset('enter', 600, 'easeOut', { opacity: [[0, 0], [0.6, 1], [1, 1]], rotateY: [[0, 90], [0.4, -20], [0.6, 10], [0.8, -5], [1, 0]] }),
  float: preset('loop', 1500, IN_OUT_SINE, { translateY: [[0, 0], [1, -8]] }, true, 'alternate'),
  glow: preset('loop', 2000, [0.4, 0, 0.6, 1], { opacity: [[0, 1], [0.5, 0.5], [1, 1]] }, true),
  headShake: preset('attention', 800, 'easeInOut', { translateX: [[0, 0], [0.065, -6], [0.185, 5], [0.315, -3], [0.435, 2], [0.5, 0], [1, 0]], rotateY: [[0, 0], [0.065, -9], [0.185, 7], [0.315, -5], [0.435, 3], [0.5, 0], [1, 0]] }),
  heartbeat: preset('attention', 900, 'easeInOut', { scale: [[0, 1], [0.14, 1.25], [0.28, 1], [0.42, 1.25], [0.7, 1], [1, 1]] }),
  jello: preset('attention', 800, 'easeInOut', { scaleX: [[0, 1], [0.2, 1.12], [0.4, 0.92], [0.6, 1.05], [0.8, 0.98], [1, 1]], scaleY: [[0, 1], [0.2, 0.88], [0.4, 1.08], [0.6, 0.95], [0.8, 1.02], [1, 1]] }),
  jump: preset('attention', 700, 'easeInOut', { translateY: [[0, 0], [0.4, -18], [0.55, -18], [0.8, 0], [1, 0]], scaleY: [[0, 1], [0.15, 0.9], [0.4, 1.05], [0.8, 0.92], [1, 1]] }),
  popIn: preset('enter', 450, OUT_BACK, { opacity: [[0, 0], [0.4, 1], [1, 1]], scale: [[0, 0.5], [1, 1]] }),
  popOut: preset('exit', 300, 'easeIn', { opacity: [[0, 1], [0.3, 1], [1, 0]], scale: [[0, 1], [0.3, 1.08], [1, 0.5]] }),
  pulse: preset('attention', 500, 'easeInOut', { scale: [[0, 1], [0.5, 1.06], [1, 1]] }),
  rubberBand: preset('attention', 800, 'easeInOut', { scaleX: [[0, 1], [0.3, 1.25], [0.4, 0.75], [0.5, 1.15], [0.65, 0.95], [0.75, 1.05], [1, 1]], scaleY: [[0, 1], [0.3, 0.75], [0.4, 1.25], [0.5, 0.85], [0.65, 1.05], [0.75, 0.95], [1, 1]] }),
  shake: preset('attention', 500, 'easeInOut', { translateX: [[0, 0], [0.1, -8], [0.3, 8], [0.5, -8], [0.7, 8], [0.9, -4], [1, 0]] }),
  slideInDown: preset('enter', 400, OUT_EXPO, { translateY: [[0, -64], [1, 0]] }),
  slideInUp: preset('enter', 400, OUT_EXPO, { translateY: [[0, 64], [1, 0]] }),
  slideOutDown: preset('exit', 300, IN_QUART, { translateY: [[0, 0], [1, 64]] }),
  slideOutUp: preset('exit', 300, IN_QUART, { translateY: [[0, 0], [1, -64]] }),
  spin: preset('loop', 1000, 'linear', { rotate: [[0, 0], [1, 360]] }, true),
  sway: preset('loop', 1600, IN_OUT_SINE, { rotate: [[0, -4], [1, 4]] }, true, 'alternate'),
  swing: preset('attention', 900, 'easeInOut', { rotate: [[0, 0], [0.2, 15], [0.4, -10], [0.6, 5], [0.8, -5], [1, 0]] }),
  tada: preset('attention', 900, 'easeInOut', { scale: [[0, 1], [0.1, 0.9], [0.2, 0.9], [0.3, 1.1], [0.9, 1.1], [1, 1]], rotate: [[0, 0], [0.1, -3], [0.2, -3], [0.3, 3], [0.4, -3], [0.5, 3], [0.6, -3], [0.7, 3], [0.8, -3], [0.9, 3], [1, 0]] }),
  wiggle: preset('attention', 600, 'easeInOut', { rotate: [[0, 0], [0.15, -6], [0.3, 6], [0.45, -4], [0.6, 4], [0.75, -2], [1, 0]] }),
  zoomIn: preset('enter', 350, OUT_EXPO, { opacity: [[0, 0], [1, 1]], scale: [[0, 0.9], [1, 1]] }),
  zoomOut: preset('exit', 250, IN_QUART, { opacity: [[0, 1], [1, 0]], scale: [[0, 1], [1, 0.9]] }),
}
