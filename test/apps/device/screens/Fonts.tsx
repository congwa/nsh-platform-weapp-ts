// 每个样本单独占一行，宽度就是文字的宽度。
import { signal, Text, type ViewRef } from "nsh";
import { samples } from "../auto";
import { arrive } from "../nav";
import { Page } from "../ui";

export function Fonts() {
  const family = signal<string | undefined>(undefined);
  const nodes = new Map<string, ViewRef>();
  setTimeout(() => arrive("fonts", { use: (name: string) => family.set(name), width: async (name: string) => (await nodes.get(name)?.measure())?.bounds.size.width ?? 0 }), 0);
  return (
    <Page>
      <Each of={samples}>
        {(sample) => (
          <Text
            ref={(node: ViewRef) => void nodes.set(sample().name, node)}
            allowFontScaling={false}
            class="self-start text-foreground"
            style={{ fontSize: sample().size, fontWeight: sample().bold ? "bold" : "normal", fontFamily: sample().custom ? family() : undefined }}
          >
            {sample().text}
          </Text>
        )}
      </Each>
    </Page>
  );
}
