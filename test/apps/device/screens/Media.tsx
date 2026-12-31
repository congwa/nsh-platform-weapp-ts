import { AudioPlayer, host, Image, Picker, signal, Text, Video } from "nsh";
import clip from "../assets/clip.mp4?url";
import { Act, Page } from "../ui";

/** 1 秒的 440 Hz：单声道，8 位，每秒 8000 个样本。 */
function tone() {
  const RATE = 8000;
  const bytes = new Uint8Array(44 + RATE);
  const view = new DataView(bytes.buffer);
  const word = (at: number, text: string) => [...text].forEach((c, i) => (bytes[at + i] = c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + RATE, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  word(36, "data");
  view.setUint32(40, RATE, true);
  for (let i = 0; i < RATE; i++) bytes[44 + i] = 128 + Math.round(90 * Math.sin((i * 440 * 2 * Math.PI) / RATE));
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

export function Media() {
  const said = signal("就绪");
  const picked = signal("");
  const film = signal(false);
  const attempt = (what: string, run: () => Promise<string>) => () => {
    said.set(`${what}……`);
    run().then((text) => said.set(`${what}：${text}`), (error) => said.set(`${what}失败：${error?.message ?? error}`));
  };
  let player: AudioPlayer | undefined;
  return (
    <Page>
      <Text class="text-foreground">{said()}</Text>
      <Act label="录 3 秒，再放出来" onPress={attempt("录音", async () => {
        const { path, ms } = (await host.call("record")) as { path: string; ms: number };
        host.post("replay", { path });
        return `${ms} ms`;
      })} />
      <Act label="选图" onPress={attempt("选图", async () => {
        const [image] = await Picker.pickImages();
        if (!image) return "没有选";
        picked.set(URL.createObjectURL(image.file!));
        return `${image.size.width}×${image.size.height}`;
      })} />
      <If when={picked()}><Image src={picked()} style={{ width: 120, height: 90, objectFit: "contain" }} /></If>
      <Act label="播放音频" onPress={attempt("音频", async () => {
        player ??= new AudioPlayer(tone());
        await player.play();
        return "应听到 1 秒的单音";
      })} />
      <Act label="播放视频" onPress={() => film.set(true)} />
      <If when={film()}><Video src={clip} controls onEnd={() => said.set("视频：放完了")} onError={(e) => said.set(`视频失败：${e.message}`)} style={{ width: 160, height: 96 }} /></If>
    </Page>
  );
}
