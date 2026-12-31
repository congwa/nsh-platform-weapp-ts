// 中文输入法：四种输入都照着显示内容；在单行输入框里打字时测「打字到显示」。
import { Scroll, signal, Text, View } from "nsh";
import { createRichEditor, Editor, Input, RichEditor, StarterKit } from "nsh/base";
import { createProbe } from "../probe";
import { measure } from "../report";
import { delays, percentile } from "../stats";
import { Act, Note } from "../ui";

const editor = createRichEditor({ extensions: [StarterKit], content: "", format: "markdown" });

export function Ime() {
  const probe = createProbe();
  const one = signal("");
  const many = signal("");
  const code = signal("");
  const rich = signal("");
  const said = signal("");
  let keys: number[] = [];
  const read = async () => {
    const { supported, records } = await probe.take();
    const values = delays(keys, records);
    const p95 = percentile(values, 0.95);
    keys = [];
    said.set(p95 === null ? (supported ? "没有收到更新" : "没有 setUpdatePerformanceListener") : `${values.length} 次输入，P95 ${p95} ms`);
    measure("ime", { typingP95: p95, count: values.length || null });
  };
  return (
    <Scroll class="flex-1 bg-background">
      <View class="gap-3 p-3">
        <Note>输入框</Note>
        <Input value={one()} onChange={({ value }) => { keys.push(Date.now()); one.set(value); }} class="rounded border border-input p-2 text-foreground" />
        <Text class="text-foreground">{`⟦${one()}⟧`}</Text>
        {probe.view()}
        <View class="flex-row items-center gap-2">
          <Act label="取数" onPress={() => void read()} />
          <Text class="flex-1 text-foreground">{said()}</Text>
        </View>
        <Note>多行输入框</Note>
        <Input value={many()} onChange={({ value }) => many.set(value)} multiline class="h-20 rounded border border-input p-2 text-foreground" />
        <Text class="text-foreground">{`⟦${many()}⟧`}</Text>
        <Note>代码编辑器</Note>
        <Editor value={code()} onChange={({ value }) => code.set(value)} language="ts" class="h-32 border border-input" />
        <Text class="text-foreground">{`⟦${code()}⟧`}</Text>
        <Note>富文本</Note>
        <RichEditor editor={editor} class="h-32 border border-input" classes={{ content: "p-3 gap-2" }} onChange={() => rich.set(editor.getMarkdown())} />
        <Text class="text-foreground">{`⟦${rich()}⟧`}</Text>
      </View>
    </Scroll>
  );
}
