// 结果：显示在首页上，复制成 JSON。
import { appInfo, Clipboard, host, signal, Storage } from "nsh";
import { autoChecks, manualChecks } from "./checks";

/** 没有对应的接口或指标时是 "none"，不当成通过。 */
export type AutoStatus = "waiting" | "running" | "pass" | "fail" | "none";
export type ManualStatus = "todo" | "pass" | "fail" | "skip";
export interface Outcome { status: AutoStatus; value?: Record<string, unknown>; note?: string }
interface Environment { brand: string | null; model: string | null; system: string | null; platform: string | null; wechat: string | null; sdk: string | null; webview: string | null }

export const environment = signal<Environment | null>(null);
export const auto = signal<Record<string, Outcome>>({});
export const manual = signal<Record<string, ManualStatus>>({});
/** 手工检查时顺带测到的数。 */
export const measured = signal<Record<string, Record<string, unknown>>>({});
export const finished = signal(false);

/** 打包时写进来的提交号。直接用 `nsh package` 打包的没有。 */
const commit = appInfo().build;
export const onPc = () => /windows|mac|pc/i.test(environment()?.platform ?? "");
export const statusOf = (item: { id: string; pc?: true }): ManualStatus => manual()[item.id] ?? (item.pc && !onPc() ? "skip" : "todo");

export const setAuto = (id: string, outcome: Outcome) => auto.set({ ...auto(), [id]: outcome });
export function answer(id: string, status: ManualStatus) {
  manual.set({ ...manual(), [id]: status });
  void keep();
}
export function measure(id: string, value: Record<string, unknown>) {
  measured.set({ ...measured(), [id]: { ...measured()[id], ...value } });
  void keep();
}

export const report = () => ({
  schema: 1,
  version: appInfo().version,
  commit,
  date: new Date().toISOString(),
  finished: finished(),
  environment: environment(),
  auto: autoChecks.map(({ id, title }) => ({ id, title, status: auto()[id]?.status ?? "waiting", value: auto()[id]?.value ?? null, note: auto()[id]?.note ?? null })),
  manual: manualChecks.map((item) => ({ id: item.id, title: item.title, status: statusOf(item), value: measured()[item.id] ?? null })),
});

// `test/device/run.ts` 从微信的存储里读这一份。
const publish = () => Storage.setItem("device-report", JSON.stringify(report()));
/** 手工检查的答案留着：换一种 keyboard 重新打包后接着做。提交号变了就作废。 */
async function keep() {
  await Storage.setItem("device-manual", JSON.stringify({ commit, manual: manual(), measured: measured() }));
  if (finished()) await publish();
}
export async function begin() {
  finished.set(false);
  auto.set({});
  await Storage.removeItem("device-report");
}
export async function finish() {
  finished.set(true);
  await publish();
}
export async function load() {
  environment.set((await host.call("environment")) as Environment);
  const kept = JSON.parse((await Storage.getItem("device-manual")) ?? "null");
  if (!kept || kept.commit !== commit) return;
  manual.set(kept.manual);
  measured.set(kept.measured);
}
export const copy = () => Clipboard.writeText(JSON.stringify(report(), null, 2));
