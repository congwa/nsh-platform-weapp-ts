import { signal, Text, View } from "nsh";
import { Button, Slider, Switch, Tab, Tabs } from "nsh/base";
import { Page } from "../ui";

export function Speech() {
  const on = signal(false);
  const level = signal(30);
  const tab = signal(0);
  return (
    <Page>
      <Button onPress={() => {}} accessibilityLabel="保存" class="self-start rounded-md bg-primary px-3 py-2"><Text class="text-primary-foreground">按钮（应读“保存”）</Text></Button>
      <Button disabled class="self-start rounded-md bg-muted px-3 py-2"><Text class="text-muted-foreground">禁用的按钮</Text></Button>
      <Switch checked={on()} onChange={({ checked }) => on.set(checked)} accessibilityLabel="通知" class="h-8 w-14 rounded-full bg-muted p-1 checked:bg-primary">
        <View class="size-6 rounded-full bg-background" style={{ marginLeft: on() ? 24 : 0 }} />
      </Switch>
      <Slider value={level()} onChange={({ value }) => level.set(Number(value))} accessibilityLabel="音量" class="h-8" trackClass="h-2 rounded-full bg-muted" rangeClass="h-2 rounded-full bg-primary" thumbClass="size-5 rounded-full bg-primary" />
      <Tabs accessibilityLabel="栏目" class="flex-row gap-3">
        <Each of={["消息", "联系人", "设置"]}>{(name, i) => <Tab selected={tab() === i()} onPress={() => tab.set(i())} class="p-2 selected:bg-muted"><Text class="text-foreground">{name()}</Text></Tab>}</Each>
      </Tabs>
      <Text class="text-foreground">{`开关 ${on() ? "开" : "关"}，音量 ${Math.round(level())}，标签 ${tab()}`}</Text>
    </Page>
  );
}
