// 正则和标准对象：在小程序里运行，和 `expected.json` 比。
// `expected.json` 由 `node test/device/expected.ts` 在 Node 里生成，应用测试再和 Chrome 核对一遍。
// 不能导入 nsh 的模块；结果要能写成 JSON。

type Case = [name: string, run: () => unknown];

const words = "Hello 世界，naïve 你好 Ünïcode 42 ½ 😀🇨🇳";

export const cases: Case[] = [
  // 正则
  ["\\p{L}", () => words.match(/\p{L}+/gu)],
  ["\\P{L}", () => words.match(/\P{L}+/gu)],
  ["\\p{Script=Han}", () => words.match(/\p{Script=Han}+/gu)],
  ["方括号里的 \\p", () => "aB9_é漢-Ω".match(/[\p{Lu}\d_]+/gu)],
  ["取反的方括号里的 \\p", () => "a-b，c 漢!".match(/[^\p{L}\s]+/gu)],
  ["\\p{N} 和 \\p{P}", () => ["1½Ⅳ三".match(/\p{N}/gu), "a.b，c！(d)".match(/\p{P}/gu)]],
  ["后行断言", () => ["价 ￥120 和 $35".match(/(?<=￥)\d+/)?.[0], "a1 b2".replace(/(?<!a)\d/g, "#")]],
  ["命名分组", () => ({ .../(?<year>\d{4})-(?<month>\d\d)/.exec("在 2026-12 发布")?.groups })],
  ["按名字替换", () => "2026-12-30".replace(/(?<y>\d+)-(?<m>\d+)-(?<d>\d+)/, "$<d>/$<m>/$<y>")],
  ["反向引用", () => "abab xyxy abba".match(/\b(\w\w)\1\b/g)],
  ["粘连", () => {
    const sticky = /\d+/y;
    sticky.lastIndex = 2;
    return [sticky.exec("ab12")?.[0], sticky.lastIndex, sticky.test("ab12")];
  }],
  ["点号匹配换行", () => [/a.b/.test("a\nb"), /a.b/s.test("a\nb")]],
  ["忽略大小写", () => [/ω/iu.test("Ω"), /ß/i.test("SS"), /É/i.test("é")]],
  ["matchAll", () => [..."k1=v1;k2=v2".matchAll(/(\w+)=(\w+)/g)].map((m) => [m[1], m[2], m.index])],
  ["按正则拆分", () => "a1b22c".split(/(\d+)/)],
  ["代理对", () => [..."😀a🇨🇳".matchAll(/./gu)].map((m) => m[0].length)],
  // 网址
  ["URL", () => {
    const url = new URL("../a b/./c?x=1&y=中#锚", "HTTPS://User:p%40ss@Example.com:443/d/e/f");
    return [url.href, url.origin, url.username, url.password, url.pathname, url.search, url.hash];
  }],
  ["中文域名", () => new URL("https://例子.测试/路径").href],
  ["不对的网址", () => ["", "http://", "//a", "http://a:99999"].map((text) => URL.canParse(text))],
  ["URLSearchParams", () => {
    const query = new URLSearchParams("b=2&a=1&a=%E4%B8%AD+x");
    query.append("c", "~!'()*");
    query.sort();
    return [query.toString(), query.getAll("a"), query.has("a", "1")];
  }],
  // 编码
  ["TextEncoder", () => [...new TextEncoder().encode("a中😀\ud800")]],
  ["TextDecoder", () => [
    new TextDecoder().decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0xe4, 0xb8, 0xff, 0x62])),
    new TextDecoder("utf-16le").decode(new Uint8Array([0x2d, 0x4e, 0x87, 0x65])),
  ]],
  ["分段解码", () => {
    const decoder = new TextDecoder();
    return [[0xe4], [0xb8, 0xad], [0xf0, 0x9f], [0x98, 0x80]].map((bytes) => decoder.decode(new Uint8Array(bytes), { stream: true }));
  }],
  ["btoa、atob", () => [btoa("a\xff\0"), atob(" YWJj "), [...atob("/+8=")].map((c) => c.charCodeAt(0))]],
  // 对象
  ["Headers", () => {
    const headers = new Headers({ "X-B": " 1 " });
    headers.append("x-b", "2");
    headers.append("A", "3");
    const out: string[][] = [];
    headers.forEach((value, name) => out.push([name, value]));
    return out;
  }],
  ["Blob", async () => {
    const blob = new Blob(["中", new Uint8Array([97, 98])], { type: "Text/Plain" });
    return [blob.size, blob.type, await blob.slice(3).text()];
  }],
  ["AbortController", () => {
    const control = new AbortController();
    let heard = 0;
    control.signal.addEventListener("abort", () => heard++, { once: true });
    control.abort();
    control.abort();
    return [heard, control.signal.aborted, control.signal.reason.name];
  }],
  ["EventTarget", () => {
    const target = new EventTarget();
    const order: string[] = [];
    target.addEventListener("x", (e) => { order.push("一"); e.stopImmediatePropagation(); });
    target.addEventListener("x", () => order.push("二"));
    return [target.dispatchEvent(new Event("x", { cancelable: true })), order];
  }],
  ["ReadableStream", async () => {
    const stream = new ReadableStream<string>({
      start(control) {
        control.enqueue("a");
        control.enqueue("b");
        control.close();
      },
    }).pipeThrough(new TransformStream<string, string>({ transform: (text, control) => control.enqueue(text + text) }));
    const reader = stream.getReader();
    const out: string[] = [];
    for (let r = await reader.read(); !r.done; r = await reader.read()) out.push(r.value);
    return out;
  }],
  ["微任务的先后", async () => {
    const order: number[] = [];
    setTimeout(() => order.push(4), 0);
    queueMicrotask(() => order.push(2));
    void Promise.resolve().then(() => order.push(3));
    order.push(1);
    await new Promise((done) => setTimeout(done, 20));
    return order;
  }],
  ["较新的方法", () => [[1, 2, 3].at(-1), "abc".at(-1), [3, 1, 2].toSorted(), [1, 2].toReversed(), [1, 2, 3].findLast((x) => x < 3), Object.hasOwn({ a: 1 }, "a"), "a.b.c".replaceAll(".", "-")]],
  ["日期", () => [new Date(Date.UTC(2024, 1, 29, 12, 30)).toISOString(), Date.parse("2026-12-30T08:00:00+08:00"), new Date("x").getTime()]],
  ["数的写法", () => [(0.1 + 0.2).toString(), (1e21).toString(), (255).toString(16), (1.005).toFixed(2), Number("0x1f"), parseInt("12px"), Number.isSafeInteger(2 ** 53)]],
  ["BigInt", () => [(2n ** 70n).toString(), BigInt.asUintN(8, 257n).toString()]],
  ["排序是稳定的", () => ["b1", "a1", "b2", "a2"].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))],
  ["规范化", () => ["é".normalize("NFD").length, "e\u0301".normalize("NFC").length, "ﬁ".normalize("NFKC")]],
];

/** 每一项的结果，写成 JSON 再读回来；抛错的记下错误的名字。 */
export async function runCases(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [name, run] of cases) {
    try {
      out[name] = JSON.parse(JSON.stringify((await run()) ?? null));
    } catch (error) {
      out[name] = { error: (error as Error)?.name ?? "Error" };
    }
  }
  return out;
}
