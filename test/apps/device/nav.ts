import type { JSX } from "nsh";
import { createNavStack } from "nsh/base";

export type Route = { name: string; depth?: number };
export const nav = createNavStack<Route>([{ name: "home" }]);

type Screen = (props: { depth: number }) => JSX.Element;
/** 每一屏都是单独的代码块，放在分包里。 */
const loaders: Record<string, () => Promise<Screen>> = {
  lazy: () => import("./screens/Lazy").then((m) => m.Lazy),
  rows: () => import("./screens/Rows").then((m) => m.Rows),
  typing: () => import("./screens/Typing").then((m) => m.Typing),
  fonts: () => import("./screens/Fonts").then((m) => m.Fonts),
  ime: () => import("./screens/Ime").then((m) => m.Ime),
  keyboard: () => import("./screens/Keyboard").then((m) => m.Keyboard),
  overlays: () => import("./screens/Overlays").then((m) => m.Overlays),
  dock: () => import("./screens/Dock").then((m) => m.Dock),
  drag: () => import("./screens/Drag").then((m) => m.Drag),
  back: () => import("./screens/Back").then((m) => m.Back),
  media: () => import("./screens/Media").then((m) => m.Media),
  speech: () => import("./screens/Speech").then((m) => m.Speech),
  appearance: () => import("./screens/Appearance").then((m) => m.Appearance),
  keys: () => import("./screens/Keys").then((m) => m.Keys),
};
export const screens = new Map<string, Screen>();

export async function show(name: string, depth = 1) {
  if (!screens.has(name)) screens.set(name, await loaders[name]());
  nav.push({ name, depth });
}

// 自动检查打开一屏后，等它挂好，拿到操作它的方法。
const waiting = new Map<string, (api: unknown) => void>();
export async function visit<T>(name: string): Promise<T> {
  const ready = new Promise<T>((done, fail) => {
    waiting.set(name, done as (api: unknown) => void);
    setTimeout(() => fail(new Error(`${name} 这一屏 20 秒没有打开`)), 20000);
  });
  await show(name);
  return ready;
}
export function arrive(name: string, api: unknown) {
  waiting.get(name)?.(api);
  waiting.delete(name);
}
