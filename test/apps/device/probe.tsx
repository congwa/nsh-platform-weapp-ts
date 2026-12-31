// 放在要测的内容里面，收集外面各层实例的更新耗时（`weapp/probe`）。
import { nativeComponent, type NativeComponentRef } from "nsh";
import type { Update } from "./stats";

export interface Taken { supported: boolean; records: Update[] }
const Native = nativeComponent<object, { taken: Taken }>("probe", { props: [], events: ["taken"] });

export interface Probe {
  view: () => ReturnType<typeof Native>;
  /** 取走到现在为止的记录。 */
  take(): Promise<Taken>;
}
export function createProbe(): Probe {
  let ref: NativeComponentRef | undefined;
  let done: ((taken: Taken) => void) | undefined;
  return {
    view: () => <Native ref={(node: NativeComponentRef) => (ref = node)} onTaken={(taken) => done?.(taken)} style={{ width: 0, height: 0 }} />,
    take: () =>
      new Promise((resolve) => {
        done = resolve;
        ref?.command("take");
        setTimeout(() => resolve({ supported: false, records: [] }), 3000);
      }),
  };
}
