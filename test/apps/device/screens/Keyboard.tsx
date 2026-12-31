import { effect, keyboardFrame, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { measure } from "../report";
import { Note } from "../ui";

export function Keyboard() {
  const text = signal("");
  effect(() => {
    const { height } = keyboardFrame();
    if (height > 0) untracked(() => measure("keyboard-resize", { height }));
  });
  return (
    <View class="flex-1 bg-background p-3" style={{ paddingBottom: 12 + keyboardFrame().height }}>
      <Text class="text-foreground">{`应用收到的键盘高度 ${keyboardFrame().height}`}</Text>
      <Note>高度一直是 0 时是 adjust，由微信把页面上推；大于 0 时是 resize，由应用让开</Note>
      <View class="flex-1" />
      <Input value={text()} onChange={({ value }) => text.set(value)} placeholder="最下面的输入框" class="rounded border border-input p-2 text-foreground" />
    </View>
  );
}
