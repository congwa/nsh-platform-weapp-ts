// 自动检查：依次运行，每项给出结果和实测值。
import { host, type InputRef, type ListRef, OffscreenCanvas, registerFont, Storage } from "nsh";
import script from "./assets/caligraphic.ttf?url";
import { runCases } from "./cases";
import { autoChecks, FONT_LIMIT, LIMIT } from "./checks";
import expected from "./expected.json";
import { nav, visit } from "./nav";
import type { Taken } from "./probe";
import { auto, begin, finish, type Outcome, setAuto } from "./report";
import { delays, durations, percentile } from "./stats";

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const errors = () => host.call("errors") as Promise<string[]>;

export interface RowsApi { list: ListRef; take(): Promise<Taken>; position(): number }
export interface TypingApi { input: InputRef; take(): Promise<Taken>; shown(): string; clear(): void }
export interface Sample { name: string; text: string; size: number; bold?: boolean; custom?: boolean }
export interface FontsApi { width(name: string): Promise<number> }

export const samples: Sample[] = [
  { name: "系统字体", text: "nsh 设备测试 123", size: 16 },
  { name: "系统字体，粗", text: "The quick brown fox jumps", size: 20, bold: true },
  { name: "标点和数字", text: "混排 abc，（标点）。42%", size: 13 },
  { name: "装进来的字体", text: "ABCDEFGHIJ 0123456789", size: 24, custom: true },
];
/** 和 `services/text.ts` 量字用的一样。 */
const SYSTEM = "system-ui, -apple-system, sans-serif";

/** 没有接口、没有收到数据时是「没有」。 */
function speed(values: number[], supported: boolean, limit: number, value: Record<string, unknown>): Outcome {
  const p95 = percentile(values, 0.95);
  const all = { p50: percentile(values, 0.5), p95, max: percentile(values, 1), count: values.length || null, ...value };
  if (p95 === null) return { status: "none", value: all, note: supported ? "没有收到更新的数据" : "没有 setUpdatePerformanceListener" };
  return { status: p95 <= limit ? "pass" : "fail", value: all };
}

const runners: Record<string, () => Promise<Outcome>> = {
  async startup() {
    const metrics = (await host.call("startup")) as Record<string, number | null>;
    return { status: "pass", value: metrics };
  },
  async lazy() {
    const start = Date.now();
    const { width } = await visit<{ width: number }>("lazy");
    return { status: width > 0 ? "pass" : "fail", value: { openMs: Date.now() - start } };
  },
  async standard() {
    const found = await runCases();
    const names = Object.keys(expected);
    const wrong = names.filter((name) => JSON.stringify(found[name]) !== JSON.stringify((expected as Record<string, unknown>)[name]));
    return { status: wrong.length ? "fail" : "pass", value: { total: names.length, different: Object.fromEntries(wrong.map((name) => [name, found[name]])) } };
  },
  async fonts() {
    const { family } = await registerFont(script);
    const page = await visit<FontsApi & { use(family: string): void }>("fonts");
    page.use(family);
    await sleep(300);
    const cx = new OffscreenCanvas(1, 1).getContext("2d");
    const wide = (sample: Sample, name: string) => {
      cx.font = `${sample.bold ? "bold " : ""}${sample.size}px ${name}`;
      return cx.measureText(sample.text).width;
    };
    const round = (n: number) => Math.round(n * 100) / 100;
    const rows = [];
    for (const sample of samples) {
      const canvas = wide(sample, sample.custom ? family : SYSTEM);
      const shown = await page.width(sample.name);
      rows.push({ name: sample.name, canvas: round(canvas), shown: round(shown), difference: round(Math.abs(canvas - shown)) });
    }
    // 字体没有装上时两边都用系统字体，宽度也相同，要另外确认。
    const custom = samples.find((s) => s.custom)!;
    const loaded = Math.abs(wide(custom, family) - wide(custom, SYSTEM)) > 1;
    const difference = Math.max(...rows.map((row) => row.difference));
    return { status: loaded && difference <= FONT_LIMIT ? "pass" : "fail", value: { loaded, difference, rows }, note: loaded ? undefined : "字体没有装上" };
  },
  async storage() {
    const text = "存储 1234".repeat(110000);
    const bytes = new TextEncoder().encode(text).length;
    const start = Date.now();
    try {
      await Storage.setItem("device-large", text);
      const written = Date.now();
      const same = (await Storage.getItem("device-large")) === text;
      return { status: same ? "pass" : "fail", value: { bytes, writeMs: written - start, readMs: Date.now() - written } };
    } finally {
      await Storage.removeItem("device-large");
    }
  },
  async scroll() {
    const page = await visit<RowsApi>("rows");
    await sleep(500);
    // 第一屏的不算。
    await page.take();
    for (let i = 1; i <= 14; i++) {
      page.list.scrollToOffset({ offset: i * 3000, animated: true });
      await sleep(450);
    }
    await sleep(300);
    const { supported, records } = await page.take();
    const position = page.position();
    if (position < 30000) return { status: "fail", value: { position }, note: "列表没有滚到位" };
    return speed(durations(records), supported, LIMIT.scroll, { position });
  },
  async typing() {
    const page = await visit<TypingApi>("typing");
    await sleep(500);
    page.clear();
    await sleep(100);
    await page.take();
    const text = "逐字输入测速 abcdefghijklmnopqrstuvwxyz0123";
    const keys: number[] = [];
    for (const char of text) {
      keys.push(Date.now());
      page.input.insertText(char);
      await sleep(120);
    }
    const { supported, records } = await page.take();
    if (page.shown() !== text) return { status: "fail", value: { shown: page.shown() }, note: "显示的和输入的不同" };
    // 由程序逐字插入：不含系统输入法到 input 事件的时间。
    return speed(delays(keys, records), supported, LIMIT.typing, { input: "insertText" });
  },
};

const LONGEST = 60000;
let running = false;
export async function runAuto() {
  if (running) return;
  running = true;
  await begin();
  for (const { id } of autoChecks) {
    setAuto(id, { status: "running" });
    const late = new Promise<Outcome>((done) => setTimeout(() => done({ status: "fail", note: `${LONGEST / 1000} 秒没有做完` }), LONGEST));
    const outcome = await Promise.race([runners[id](), late]).catch((error): Outcome => ({ status: "fail", note: String(error?.message ?? error) }));
    // 等返回的动画走完，下一项再打开新的一屏。
    if (nav.routes().length > 1) {
      nav.popToRoot();
      await sleep(600);
    }
    setAuto(id, outcome);
    // 后面几项里的报错也算在「没有报错」里。
    const found = await errors();
    if (found.length) setAuto("startup", { ...auto().startup, status: "fail", note: found.join("\n") });
  }
  await finish();
  running = false;
}
