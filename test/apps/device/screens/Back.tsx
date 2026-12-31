import { Text } from "nsh";
import { nav } from "../nav";
import { Act, Page } from "../ui";

export const Back = (props: { depth: number }) => (
  <Page>
    <Text class="text-foreground">{`这是第 ${props.depth} 层，栈里有 ${nav.routes().length - 1} 层`}</Text>
    <Act label="再进一层" onPress={() => nav.push({ name: "back", depth: props.depth + 1 })} />
    <Act label="退一层" onPress={() => nav.pop()} />
    <Act label="回首页" onPress={() => nav.popToRoot()} />
  </Page>
);
