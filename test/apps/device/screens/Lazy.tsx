import { Text, type ViewRef } from "nsh";
import { arrive } from "../nav";
import { Page } from "../ui";

export function Lazy() {
  let view: ViewRef;
  // 画出来了才算打开。
  setTimeout(() => void view.measure().then((m) => arrive("lazy", { width: m?.bounds.size.width ?? 0 })), 0);
  return <Page><Text ref={(node: ViewRef) => (view = node)} class="self-start text-foreground">分包里的屏</Text></Page>;
}
