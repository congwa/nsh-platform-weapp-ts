import { Text, View } from "nsh";
import { DockArea, type DockAreaRef } from "nsh/base";
import { Act, Page } from "../ui";

export function Dock() {
  let area: DockAreaRef;
  return (
    <Page>
      <Act label="打开抽屉" onPress={() => area.setDockOpen("left", true)} />
      <DockArea
        ref={(ref: DockAreaRef) => (area = ref)}
        defaultLayout={{ center: { type: "tabs", panels: ["正文"] }, left: { layout: { type: "tabs", panels: ["目录"] }, size: 220 } }}
        renderPanel={({ id }) => <View class="flex-1 bg-background p-3"><Text class="text-foreground">{`面板 ${id}`}</Text></View>}
        tabClass="p-2"
        drawerClass="bg-background"
        backdropClass="bg-black/50"
        class="flex-1 border border-border"
      />
    </Page>
  );
}
