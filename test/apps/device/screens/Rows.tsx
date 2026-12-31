// 1000 行的列表：自动检查用命令连续滚动，手工检查用手快速滑动。
import { List, type ListRef, signal, Text, View } from "nsh";
import type { RowsApi } from "../auto";
import { arrive } from "../nav";
import { createProbe } from "../probe";
import { measure } from "../report";
import { durations, percentile } from "../stats";
import { Act } from "../ui";

const rows = Array.from({ length: 1000 }, (_, i) => ({ id: i, name: `第 ${i} 行`, detail: `说明 ${(i * 7919) % 1000}` }));

export function Rows() {
  const probe = createProbe();
  const said = signal("手滑一阵，停下后点“取数”");
  let list: ListRef;
  let at = 0;
  setTimeout(() => arrive("rows", { list, take: probe.take, position: () => Math.round(at) } satisfies RowsApi), 100);
  const read = async () => {
    const { supported, records } = await probe.take();
    const values = durations(records);
    const p95 = percentile(values, 0.95);
    said.set(p95 === null ? (supported ? "没有收到更新" : "没有 setUpdatePerformanceListener") : `${values.length} 次更新，P95 ${p95} ms`);
    measure("fling", { p95, count: values.length || null });
  };
  return (
    <View class="flex-1 bg-background">
      <View class="flex-row items-center gap-2 p-2">
        <Act label="取数" onPress={() => void read()} />
        <Text class="flex-1 text-foreground">{said()}</Text>
      </View>
      <List each={rows} keyExtractor={(row) => String(row.id)} estimatedItemSize={44} class="flex-1" ref={(node: ListRef) => (list = node)} onScroll={(e) => (at = e.offset.y)} header={() => probe.view()}>
        {(row) => (
          <View class="h-11 flex-row items-center justify-between border-b border-border px-3">
            <Text class="text-foreground">{row().name}</Text>
            <Text class="text-muted-foreground">{row().detail}</Text>
          </View>
        )}
      </List>
    </View>
  );
}
