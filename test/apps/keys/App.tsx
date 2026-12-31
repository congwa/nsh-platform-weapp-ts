// 键盘自测应用：焦点、快捷键和组件的方向键，结果写在顶上的一行文字里。
import { keymap, mount, signal, Text, View } from "nsh";
import { Button, Dialog, Input, Select, ShortcutInput, Slider, Tab, Tabs } from "nsh/base";

const log = signal("就绪");
const add = (text: string) => log.set(`${log()} ${text}`);

function App() {
  const open = signal(false);
  const tab = signal("a");
  const level = signal(20);
  const size = signal("s");
  const shortcut = signal("");
  const name = signal("");
  keymap.bind("mod+k", () => add("快捷键"));
  return (
    <View class="flex-1 gap-3 bg-background p-3" onKeyDown={(e) => e.key === "x" && add(`上级收到${e.key}`)}>
      <Text class="text-foreground">{log()}</Text>
      <Text class="text-foreground">{`标签${tab()} 滑块${level()} 尺寸${size()} 录到${shortcut()} 名字${name()}`}</Text>
      <Button onPress={() => open.set(true)} class="rounded-md bg-primary px-3 py-2 focus-visible:bg-destructive"><Text>打开</Text></Button>
      <Tabs class="flex-row gap-2">
        <Each of={["a", "b", "c"]}>{(item) => <Tab selected={tab() === item()} onPress={() => tab.set(item())}><Text>{`页${item()}`}</Text></Tab>}</Each>
      </Tabs>
      <Slider value={level()} onChange={({ value }) => level.set(Number(value))} class="h-8" trackClass="h-2 rounded-full bg-muted" rangeClass="h-2 rounded-full bg-primary" thumbClass="size-5 rounded-full bg-primary" />
      <Select value={size()} onChange={({ value }) => size.set(value ?? "")} items={[{ value: "s", title: "小" }, { value: "m", title: "中" }, { value: "l", title: "大" }]} trigger={<View class="h-9 border border-input px-2"><Text>选尺寸</Text></View>} renderItem={(item) => <Text>{item.title}</Text>} popupClass="bg-popover" />
      <ShortcutInput value={shortcut()} onChange={({ value }) => shortcut.set(value)} placeholder="录快捷键" class="h-9 border border-input px-2" />
      <Input value={name()} onChange={({ value }) => name.set(value)} placeholder="名字" class="rounded border border-input p-2 text-foreground" />
      <Dialog open={open()} onOpenChange={(e) => { open.set(e.open); add(e.open ? "开" : "关"); }} class="m-auto">
        <View class="gap-2 bg-background p-6">
          <Button onPress={() => add("按了一")}><Text>弹窗一</Text></Button>
          <Button onPress={() => add("按了二")}><Text>弹窗二</Text></Button>
        </View>
      </Dialog>
    </View>
  );
}

mount(App);
