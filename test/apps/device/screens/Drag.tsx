import { signal, Text, View } from "nsh";
import { DockArea, ResizablePanel, ResizablePanelGroup, Slider } from "nsh/base";
import { Page } from "../ui";

export function Drag() {
  const split = signal("没有拖过");
  const level = signal(20);
  return (
    <Page>
      <View style={{ height: 100 }}>
        <ResizablePanelGroup axis="horizontal" handleClass="w-3 bg-border" onResize={({ sizes }) => split.set(sizes.map(Math.round).join(" / "))}>
          <ResizablePanel size={120}><Text class="text-foreground">左</Text></ResizablePanel>
          <ResizablePanel><Text class="text-foreground">右</Text></ResizablePanel>
        </ResizablePanelGroup>
      </View>
      <Text class="text-foreground">{`分栏 ${split()}`}</Text>
      <Slider value={level()} onChange={({ value }) => level.set(Number(value))} class="h-8" trackClass="h-2 rounded-full bg-muted" rangeClass="h-2 rounded-full bg-primary" thumbClass="size-5 rounded-full bg-primary" />
      <Text class="text-foreground">{`滑块 ${Math.round(level())}`}</Text>
      <DockArea
        compact={false}
        tabClass="p-2"
        defaultLayout={{ center: { type: "split", axis: "vertical", children: [{ type: "tabs", panels: ["甲", "乙", "丙"] }, { type: "tabs", panels: ["丁"] }] } }}
        renderPanel={({ id }) => <View class="flex-1 p-3"><Text class="text-foreground">{`面板 ${id}`}</Text></View>}
        class="flex-1 border border-border"
      />
    </Page>
  );
}
