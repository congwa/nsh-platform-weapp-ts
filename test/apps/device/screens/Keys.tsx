// PC 端键盘：上面记下微信报告了哪些键，下面是可以用键盘操作的组件。
import { host, keymap, signal, Text, View } from "nsh";
import { DataTable, Dialog, Input, Menu, MenuItem, Tab, Tabs } from "nsh/base";
import { measure } from "../report";
import { Act, Note } from "../ui";

const people = Array.from({ length: 30 }, (_, i) => ({ name: `第 ${i} 行`, score: (i * 37) % 100 }));

export function Keys() {
  const available = signal<boolean | null>(null);
  const seen = signal<string[]>([]);
  const hits = signal(0);
  const tab = signal(0);
  const chosen = signal("");
  const dialog = signal(false);
  const text = signal("");
  void host.call("keys").then((yes) => {
    available.set(yes === true);
    measure("pc-keys", { onKeyDown: yes === true ? true : null });
  });
  // 微信报不报告 Ctrl、Meta 自己的按下和抬起，由这里确认。
  host.on("key", (e) => {
    const { key, down } = e as { key: string; down: boolean };
    const name = `${key}${down ? "↓" : "↑"}`;
    if (seen().includes(name)) return;
    seen.set([...seen(), name]);
    measure("pc-keys", { keys: seen() });
  });
  keymap.bind("mod+k", () => {
    hits.set(hits() + 1);
    measure("pc-keys", { shortcut: hits() });
  });
  return (
    <View class="flex-1 gap-3 bg-background p-3">
      <Text class="text-foreground">{`wx.onKeyDown ${available() === null ? "……" : available() ? "有" : "没有"}；收到过 ${seen().join(" ") || "无"}`}</Text>
      <Text class="text-foreground">{`${keymap.label("mod+k")} 触发了 ${hits()} 次`}</Text>
      <Tabs class="flex-row gap-3">
        <Each of={["甲", "乙", "丙"]}>{(name, i) => <Tab selected={tab() === i()} onPress={() => tab.set(i())} class="p-2 selected:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><Text class="text-foreground">{name()}</Text></Tab>}</Each>
      </Tabs>
      <View class="flex-row items-center gap-2">
        <Menu presentation="popover" popupClass="rounded-md border border-border bg-background p-1" trigger={<Act label="菜单" onPress={() => {}} />}>
          <Each of={["复制", "移动", "删除"]}>{(name) => <MenuItem onSelect={() => chosen.set(name())} class="p-2 data-highlighted:bg-muted"><Text class="text-foreground">{name()}</Text></MenuItem>}</Each>
        </Menu>
        <Act label="对话框" onPress={() => dialog.set(true)} />
        <Text class="text-foreground">{`选了 ${chosen() || "无"}`}</Text>
      </View>
      <Input value={text()} onChange={({ value }) => text.set(value)} placeholder="在这里打字" class="rounded border border-input p-2 text-foreground" />
      <Note>表格：点一下，再用方向键</Note>
      <DataTable columns={[{ key: "name", title: "名字" }, { key: "score", title: "分数" }]} data={people} class="flex-1 border border-border" />
      <Dialog open={dialog()} onOpenChange={({ open }) => dialog.set(open)} class="m-auto rounded-lg bg-background p-6" backdropClass="bg-black/50">
        <Text class="text-foreground">按 Esc 关闭</Text>
      </Dialog>
    </View>
  );
}
