// 自己画文字的组件：富文本、代码编辑器、终端，以及文档和表格。
import { mount, Scroll, signal, Text, View } from "nsh";
import { Button, createRichEditor, DataTable, DockArea, Editor, RichEditor, setTextSelection, StarterKit, TableKit, Terminal, type TerminalRef, TextView } from "nsh/base";

const editor = createRichEditor({ extensions: [StarterKit, TableKit], content: "", format: "markdown" });
const list = Array.from({ length: 100000 }, (_, i) => ({ name: `第 ${i} 行` }));
const pages = ["富文本", "代码", "终端", "文档", "表格", "停靠"];

function App() {
  const page = signal(0);
  const source = signal("");
  const code = signal("a\nb");
  let terminal: TerminalRef;
  return (
    <View class="flex-1 bg-background">
      <View class="flex-row gap-2 p-2">
        <Each of={pages}>{(name, i) => <Button onPress={() => page.set(i())}><Text class="text-foreground">{name()}</Text></Button>}</Each>
        <Button onPress={() => { editor.setContent("# 头\n\n尾", "markdown"); editor.run(setTextSelection(2)); editor.focus(); }}><Text class="text-foreground">清空</Text></Button>
      </View>
      <If when={page() === 0}>
        <RichEditor editor={editor} placeholder="写点什么" class="h-60" classes={{ content: "p-3 gap-2", nodes: { bulletList: "pl-5", orderedList: "pl-5" } }} onChange={() => source.set(editor.getMarkdown())} />
        <Scroll class="flex-1"><Text testID="markdown" class="text-foreground">{`⟦${source()}⟧`}</Text></Scroll>
      </If>
      <If when={page() === 1}>
        <Editor value={code()} onChange={({ value }) => code.set(value)} language="ts" class="h-60" />
        <Text class="text-foreground">{`⟦${code()}⟧`}</Text>
      </If>
      <If when={page() === 2}>
        <Terminal ref={(t) => { terminal = t; t.write("$ "); }} onData={({ data }) => terminal.write(data.replace("\r", "\r\n$ "))} class="h-60" />
      </If>
      <If when={page() === 3}>
        <TextView markdown={"# 标题\n\n**粗**和 $x^2$\n\n- 一\n- 二"} class="p-3" />
      </If>
      <If when={page() === 5}>
        <DockArea
          defaultLayout={{
            center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["甲", "乙"] }, { type: "tabs", panels: ["丙"] }], sizes: [300, null] },
            left: { layout: { type: "tabs", panels: ["丁"] }, size: 200 },
          }}
          renderPanel={({ id }) => <View testID={`panel-${id}`} class="flex-1"><Text class="text-foreground">{`面板${id}`}</Text></View>}
          class="flex-1"
        />
      </If>
      <If when={page() === 4}>
        <DataTable columns={[{ key: "name", title: "甲" }]} data={list} class="flex-1" />
      </If>
    </View>
  );
}

mount(() => <App />);
