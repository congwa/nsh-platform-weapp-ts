// 自己画文字的组件：富文本、代码编辑器、终端，以及文档和表格。
import { mount, Scroll, signal, Text, View } from "nsh";
import { Button, createRichEditor, DataTable, DockArea, Editor, ResizablePanel, ResizablePanelGroup, RichEditor, type RichEditorRef, setTextSelection, StarterKit, TableKit, Terminal, type TerminalRef, TextView } from "nsh/base";

const editor = createRichEditor({ extensions: [StarterKit, TableKit], content: "", format: "markdown" });
const list = Array.from({ length: 100000 }, (_, i) => ({ name: `第 ${i} 行` }));
const pages = ["富文本", "代码", "终端", "文档", "表格", "停靠", "长文", "分栏"];
// 高低不一的 400 段：只建看得见的，其余的高度先估算。
const TARGET = 352;
const lines = Array.from({ length: 400 }, (_, i) => (i === TARGET ? "目标" : i % 50 === 49 ? "很长的一段。".repeat(60) : `第 ${i} 段`));
const long = createRichEditor({ content: { type: "doc", content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) } });
const at = lines.slice(0, TARGET).reduce((n, line) => n + line.length + 2, 0);

function App() {
  const page = signal(0);
  const source = signal("");
  const code = signal("a\nb");
  let terminal: TerminalRef;
  let book: RichEditorRef;
  const split = signal("未拖");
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
      <If when={page() === 7}>
        <View style={{ height: 100 }}>
          <ResizablePanelGroup axis="horizontal" handleClass="w-1 h-10 bg-border" renderHandle={(handle) => <Text class="text-xs text-foreground">{handle.state === "dragging" ? "拖" : "柄"}</Text>} onResize={({ sizes }) => split.set(sizes.map(Math.round).join("/"))}>
            <ResizablePanel size={100}><Text class="text-foreground">左</Text></ResizablePanel>
            <ResizablePanel><Text class="text-foreground">右</Text></ResizablePanel>
          </ResizablePanelGroup>
        </View>
        <Text class="text-foreground">{`分栏 ${split()}`}</Text>
      </If>
      <If when={page() === 6}>
        <View class="flex-row gap-2 p-2">
          <Button onPress={() => book.scrollToPosition(at, { block: "center" })}><Text class="text-foreground">居中</Text></Button>
          <Button onPress={() => book.setScrollOffset({ x: 0, y: 0 })}><Text class="text-foreground">回顶</Text></Button>
        </View>
        <RichEditor editor={long} ref={(r) => (book = r)} class="h-60" />
      </If>
      <If when={page() === 4}>
        <DataTable columns={[{ key: "name", title: "甲" }]} data={list} class="flex-1" />
      </If>
    </View>
  );
}

mount(() => <App />);
