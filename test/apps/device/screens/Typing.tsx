// 打字测速：输入框由应用控制，下面照着显示一遍。
import { type InputRef, signal, Text } from "nsh";
import { Input } from "nsh/base";
import type { TypingApi } from "../auto";
import { arrive } from "../nav";
import { createProbe } from "../probe";
import { Page } from "../ui";

export function Typing() {
  const probe = createProbe();
  const text = signal("");
  let input: InputRef;
  setTimeout(() => arrive("typing", { input, take: probe.take, shown: text, clear: () => text.set("") } satisfies TypingApi), 100);
  return (
    <Page>
      <Input ref={(node: InputRef) => (input = node)} value={text()} onChange={({ value }) => text.set(value)} placeholder="自动输入" class="rounded border border-input p-2 text-foreground" />
      <Text class="text-foreground">{text()}</Text>
      {probe.view()}
    </Page>
  );
}
