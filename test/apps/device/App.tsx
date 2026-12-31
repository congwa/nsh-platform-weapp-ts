// 设备测试：打开后自己运行自动检查，手工检查由人判断，结果复制成 JSON。
import { host, mount, Scroll, signal, Text, View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { runAuto } from "./auto";
import { autoChecks, type Check, type Manual, manualChecks } from "./checks";
import { nav, screens, show } from "./nav";
import { answer, auto, copy, environment, finished, load, manual, measured, statusOf } from "./report";
import { Act, Note } from "./ui";

const LABEL: Record<string, string> = { waiting: "等待", running: "运行中", pass: "通过", fail: "失败", none: "没有", todo: "未做", skip: "不适用" };
const COLOR: Record<string, string> = { pass: "text-green-600", fail: "text-red-600", none: "text-amber-600" };
/** 没有的数写「没有」，不写 0。 */
const words = (value: unknown): string =>
  value === null || value === undefined ? "没有" : typeof value !== "object" ? String(value) : Array.isArray(value) ? value.map(words).join("；") : Object.entries(value).map(([key, v]) => `${key} ${words(v)}`).join("，") || "无";

const copied = signal("");

function Status(props: { status: string }) {
  return <Text class={`font-semibold ${COLOR[props.status] ?? "text-muted-foreground"}`}>{LABEL[props.status]}</Text>;
}

function AutoRow(props: { check: Check }) {
  const outcome = () => auto()[props.check.id];
  return (
    <View class="gap-1 border-b border-border py-2">
      <View class="flex-row justify-between gap-2">
        <Text class="flex-1 text-foreground">{props.check.title}</Text>
        <Status status={outcome()?.status ?? "waiting"} />
      </View>
      <Note>{props.check.expect}</Note>
      <If when={outcome()?.value}><Text class="text-sm text-foreground">{words(outcome()?.value)}</Text></If>
      <If when={outcome()?.note}><Text class="text-sm text-red-600">{outcome()?.note}</Text></If>
    </View>
  );
}

function ManualRow(props: { check: Manual }) {
  const { check } = props;
  return (
    <View class="gap-1 border-b border-border py-2">
      <View class="flex-row justify-between gap-2">
        <Text class="flex-1 text-foreground">{check.title}</Text>
        <Status status={statusOf(check)} />
      </View>
      <Note>{`操作：${check.steps}`}</Note>
      <Note>{`应有的现象：${check.expect}`}</Note>
      <If when={measured()[check.id]}><Text class="text-sm text-foreground">{words(measured()[check.id])}</Text></If>
      <View class="flex-row gap-2">
        <Act label="打开" onPress={() => void show(check.screen)} />
        <Act label="符合" onPress={() => answer(check.id, "pass")} />
        <Act label="不符合" onPress={() => answer(check.id, "fail")} />
      </View>
    </View>
  );
}

function Home() {
  return (
    <NavPage title="设备测试">
      <Scroll class="flex-1 bg-background">
        <View class="gap-3 p-3">
          <Text class="text-foreground">{finished() ? "自动检查做完了" : "正在运行自动检查"}</Text>
          <Note>{words(environment())}</Note>
          <View class="flex-row gap-2">
            <Act label="复制结果" onPress={() => void copy().then((r) => copied.set(r === "written" ? "已复制" : `没有复制：${r}`))} />
            <Act label="重新运行" onPress={() => void runAuto()} />
            <Text class="self-center text-foreground">{copied()}</Text>
          </View>
          <Text class="text-lg font-semibold text-foreground">自动检查</Text>
          <Each of={autoChecks}>{(check) => <AutoRow check={check()} />}</Each>
          <Text class="text-lg font-semibold text-foreground">{`手工检查（已做 ${Object.keys(manual()).length} 项）`}</Text>
          <Each of={manualChecks}>{(check) => <ManualRow check={check()} />}</Each>
        </View>
      </Scroll>
    </NavPage>
  );
}

function App() {
  return (
    <View class="flex-1 bg-background">
      <NavStack state={nav} class="flex-1">
        {(route) => {
          const Screen = screens.get(route.name);
          return Screen ? <NavPage title={route.name}><Screen depth={route.depth ?? 1} /></NavPage> : <Home />;
        }}
      </NavStack>
    </View>
  );
}

mount(App);
void load().then(runAuto, (error) => host.post("errors", String(error)));
