import { type JSX, Text, View } from "nsh";
import { Button } from "nsh/base";

export const Act = (props: { label: string; onPress: () => void }) => (
  <Button onPress={props.onPress} class="rounded-md bg-primary px-3 py-2 active:opacity-60 focus-visible:ring-2 focus-visible:ring-ring">
    <Text class="text-primary-foreground">{props.label}</Text>
  </Button>
);
export const Note = (props: { children?: JSX.Element }) => <Text class="text-sm text-muted-foreground">{props.children}</Text>;
export const Page = (props: { children?: JSX.Element }) => <View class="flex-1 gap-3 bg-background p-3">{props.children}</View>;
