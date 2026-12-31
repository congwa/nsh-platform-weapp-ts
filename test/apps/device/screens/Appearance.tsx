import { colorScheme, fontScale, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Act, Note, Page } from "../ui";

export function Appearance() {
  const text = signal("输入框里的字");
  return (
    <Page>
      <Text class="text-foreground">{`配色 ${colorScheme()}，字体倍数 ${Math.round(fontScale() * 100) / 100}`}</Text>
      <Text class="text-lg font-semibold text-foreground">标题：界面跟着系统变</Text>
      <Text class="text-foreground">一段正文，字体放大后应当折行，不应当被截断或压住下面的内容。</Text>
      <Note>次要的文字</Note>
      <View class="rounded-lg border border-border bg-card p-3"><Text class="text-card-foreground">卡片里的字</Text></View>
      <Act label="按钮上的字" onPress={() => {}} />
      <Input value={text()} onChange={({ value }) => text.set(value)} class="rounded border border-input p-2 text-foreground" />
    </Page>
  );
}
