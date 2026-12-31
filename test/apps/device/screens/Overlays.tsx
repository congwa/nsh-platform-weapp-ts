import { signal, Text, View } from "nsh";
import { Dialog, Sheet } from "nsh/base";
import { Act, Note, Page } from "../ui";

export function Overlays() {
  const dialog = signal(false);
  const sheet = signal(false);
  const log = signal("还没有关过");
  return (
    <Page>
      <Act label="打开对话框" onPress={() => dialog.set(true)} />
      <Act label="打开抽屉" onPress={() => sheet.set(true)} />
      <Note>两个的遮罩都是 50% 的黑色</Note>
      <Text class="text-foreground">{log()}</Text>
      <Dialog open={dialog()} onOpenChange={({ open }) => { dialog.set(open); if (!open) log.set("对话框关了"); }} closeOnBackdropPress class="mt-auto rounded-t-xl bg-background p-6" backdropClass="bg-black/50">
        <View class="h-60"><Text class="text-foreground">点上面的遮罩</Text></View>
      </Dialog>
      <Sheet closeOnSwipe open={sheet()} onOpenChange={({ open }) => { sheet.set(open); if (!open) log.set("抽屉关了"); }} popupClass="rounded-t-xl bg-background p-6" backdropClass="bg-black/50">
        <View class="h-60"><Text class="text-foreground">往下滑，或点上面的遮罩</Text></View>
      </Sheet>
    </Page>
  );
}
