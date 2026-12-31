# nsh-platform-weapp-ts

[简体中文](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/README.md) | English

A WeChat Mini Program platform for [Native Shell](https://github.com/longbridge/nsh) (nsh), without WebAssembly. Existing TSX apps keep their UI code: `nsh package --target weapp-ts` generates a Mini Program project.

WeChat lays out the UI (WXSS). The official `nsh/base` components exist only in Rust, so this project implements them in TypeScript with the same API and look. `import { Button } from "nsh/base"` in your app stays as it is.

This is a community project, not an official Native Shell package.

> [!WARNING]
> It has not been run in WeChat DevTools or on a real device yet. It has only been tested in headless Chrome with a simulated `wx`. See [Testing](#testing).

## Comparison

There is also a version that uses the official engine compiled to wasm: [nsh-platform-weapp](https://github.com/congwa/nsh-platform-weapp) (`--target weapp`). Both can be installed side by side.

| | `weapp-ts` (this project) | `weapp` |
| --- | --- | --- |
| Layout and components | Laid out by WeChat, components in TypeScript | Official engine (wasm) |
| Main package of the official `tasks` example | 0.30 MB | 1.49 MB |
| Official gallery | 1.55 MB main package, two subpackages | Over the limit, cannot be uploaded |
| Consistency with official nsh | Same API, behavior checked item by item; must be updated when nsh changes | The components are the official ones |
| Rust apps | Not supported | See its README for what is supported |

## Usage

Requires Node 22.18+, nsh 0.11.0+, WeChat base library 2.21.1+ and [WeChat DevTools](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html).

```sh
npm install -g nsh-platform-weapp-ts@beta   # beta, follows official 0.12.0
npm install -g nsh-platform-weapp-ts        # 0.11.1, follows official 0.11.0

cd my-app
nsh package --target weapp-ts --out dist   # generate the project; open dist in WeChat DevTools
nsh run --target weapp-ts                  # generate it and open DevTools
nsh dev --target weapp-ts                  # same, and regenerate when the source changes
nsh test --target weapp-ts                 # run the app's tests in nsh's headless engine, without this project's runtime
```

Turn on the service port in DevTools under Settings → Security. If the DevTools command line tool is not in its default location, set `WECHAT_DEVTOOLS_CLI`.

## Versions

The first two numbers match the official nsh version. The third is this project's own and does not have to equal the official one: for example, 0.11.1 of this project was checked against official 0.11.0.

| This project | Checked against official nsh | Notes |
| --- | --- | --- |
| 0.12.0-beta.1 | 0.12.0 ([`7b4d3a7`](https://github.com/longbridge/nsh/tree/v0.12.0)) | Beta. Follows official 0.12.0; see the [changelog](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/CHANGELOG.md) |
| 0.11.1 | 0.11.0 ([`02c8f4f`](https://github.com/longbridge/nsh/tree/v0.11.0)) | First version on npm; adds English documentation, same runtime code as 0.11.0 |
| 0.11.0 | 0.11.0 ([`02c8f4f`](https://github.com/longbridge/nsh/tree/v0.11.0)) | GitHub only |

The app tests of 0.12.0-beta.1 pass with the nsh command line of 0.11.0, 0.11.1 and 0.12.0. Components behave as in official 0.12.0, also when the app still uses an 0.11 command line.

## Configuration

`weapp.json` in the app's root. Every field is optional:

| Field | Default | Description |
| --- | --- | --- |
| `appid` | Guest ID | `--appid` on the command line takes precedence |
| `navigation` | `"default"` | With `"custom"` the app draws its own navigation bar; `safeArea()` gives the safe area and `host.params.capsule` the position of the capsule button |
| `keyboard` | `"adjust"` | WeChat pushes the page up; with `"resize"` the keyboard height goes to `keyboardFrame()` and `env(keyboard-inset-height)` |
| `package` | `"auto"` | Lazy-loaded code moves to subpackages when the main package is too large; `"main"` and `"split"` force one or the other |
| `webView` | `false` | Open https links in a `<web-view>` page; the domains must be registered as business domains |
| `darkMode` | `true` | Follow the system's dark mode |
| `followFontSize` | `true` | Follow WeChat's font size |
| `baseUrl` | `https://app.invalid/` | Base for relative URLs in the app |
| `components` | `{}` | Mini Program components, see below |
| `host` | — | Module that `host.call` calls, see below |
| `app`, `project` | `{}` | Merged into `app.json` and `project.config.json`; pages and subpackages in `app` go after the generated ones |

When you generate again, a `project.config.json` changed in DevTools is kept; only the few fields the code needs to run are rewritten.

### Capabilities

The rules are the official ones, from `capabilities` in `nsh.json`:

- Not declared: everything is allowed except host methods (`host`), TCP (`network.sockets`), `fs/promises` and `process.exit`, which must be listed.
- Declared: anything not listed is refused with the error `code` `ERR_ACCESS_DENIED`. Images and videos that are not listed are not shown and trigger `onError`.

### Calling WeChat

`nsh/host` is the channel between the app and WeChat. Names used with `host.call` and `host.post` must be listed in `capabilities.host` of `nsh.json`, or they fail:

```tsx
import { host } from "nsh";

const { code } = await host.call("wx.login");                 // any wx. API
host.post("share", { title: "Look at this", path: "/item/1" }); // share card
host.on("show", (options) => {});                             // WeChat events
host.params.launch;                                           // launch options
```

APIs without callbacks (names ending in `Sync` or `Manager`, or starting with `create`, `on`, `report` and so on) return their result directly. Pass an array for several arguments: `host.call("wx.setStorageSync", ["key", 1])`.

```jsonc
// nsh.json
{ "capabilities": { "host": ["wx.login", "share", "add"] } }
```

`host` in `weapp.json` points to a module whose exported functions are called by name:

```js
// weapp/host.js
exports.add = ({ a, b }, { wx, send }) => a + b
```

### Using Mini Program components

Write components that only WeChat has, such as maps and live streams, as ordinary custom components in the `weapp/` directory and show them with `nativeComponent`:

```jsonc
// weapp.json
{ "components": { "meter": "weapp/meter/index" } }
```

```tsx
const Meter = nativeComponent<{ value: number }, { change: { value: number } }>("meter", { props: ["value"], events: ["change"] });
```

The component reads its props from the `props` property and commands `{ name, args }` from the `command` property. It sends events with `triggerEvent('event', { name, data })` and reports its size with `triggerEvent('size', { width, height })`. A full example is in [`test/apps/kit`](https://github.com/congwa/nsh-platform-weapp-ts/tree/v0.12.0-beta.1/test/apps/kit).

## Package size

nsh 0.12.0, minified. WeChat limits one package to 2 MB and all of them to 30 MB:

| App | Code | Main package | Subpackages |
| --- | --- | --- | --- |
| `test/apps/tasks` (official example) | 0.23 MB | 0.30 MB | — |
| `test/apps/kit` | 0.33 MB | 0.40 MB | 2 KB |
| `test/apps/editors` (code editor, rich text, terminal, formulas) | 1.87 MB | 1.94 MB | — |
| Official gallery (uses nearly every component) | 3.78 MB | 1.55 MB | 1.77 MB, 1.11 MB |

The largest parts are the glyphs for formulas (0.74 MB), rich text (0.32 MB) and code highlighting. Make pages that use them `lazy`.

## Main differences from other platforms

| Feature | In a Mini Program |
| --- | --- |
| Apps written in Rust | Not supported |
| `Shader`, `ShaderEffect`, screen effects | Only the content inside is shown |
| `gpuView` | Its style and children are shown, the drawing is not; `onError` is called once |
| Inline `WebView` | Shown empty; use `openUrl` to open a separate page |
| `fetch` with `PATCH` | Fails |
| Local notifications, badges, copying images, screen color picker | Return failure |
| Keyboard: focus, arrow keys, `onKeyDown`, `keymap`, `ShortcutInput` | Only in WeChat for Windows and macOS (base library 3.6.0+), and not while an input or editor has the focus |
| `contextMenu` | No context menu |
| Copying a `DataTable` range | Tab-separated text only, no HTML table |
| `spellCheck`, `autoCorrect`, `autoCapitalize`, `autoComplete`, `pasteBehavior` and the e-mail and ASCII keyboards of inputs | No effect |
| `Dialog` `presentation` | Always fills the window; use `Sheet` to swipe down |
| `tooltip` and other hover behavior | Not shown, except `<Tooltip open>` |
| `onTextLayout`, `adjustsFontSizeToFit` | No effect |
| Selected text of plain text and `TextView` | Can be selected and copied by long press, but `selectedText()` is empty and `onSelectionChange` does not fire |
| `nsh/updater` | Maps to `wx.getUpdateManager`; methods that download or install packages return "platform not supported" |

This is the short list. The [Chinese README](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/README.md) has the full table with reasons, and describes how the project works inside. DevTools prints one console warning when an app uses one of these. Command line messages and warnings are in Chinese.

## Testing

```sh
npm test            # type check and unit tests
npm run test:app    # package test/apps and drive them in headless Chrome (needs nsh and Chrome)
```

`test:app` runs the generated projects with [glass-easel](https://github.com/wechat-miniprogram/glass-easel), WeChat's open source component framework, and a simulated `wx`. In that environment, the official gallery was compared screenshot by screenshot with the web version of nsh 0.11.0. All 77 phone-width pages of the 0.12.0 gallery open without errors; they have not been compared with the official web version. `npm run test:compat` runs the official compatibility cases of 0.12.0: 274 cases, 6794 steps, of which 6449 match and 345 differ. The reason for each difference is in `test/compat/expected.json`.

**It has not been run in WeChat DevTools or on a real device.** These can only be confirmed there:

- startup time, memory, and the speed of `setData` while a long list scrolls fast;
- Chinese input methods in the code editor and rich text;
- `require.async` for subpackages, font loading and text measurement on an offscreen canvas;
- `WXSS` differences on old systems.

## License

[Apache-2.0](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/LICENSE). Third-party code and data that go into the Mini Program are listed in [NOTICE](https://github.com/congwa/nsh-platform-weapp-ts/blob/v0.12.0-beta.1/NOTICE).
