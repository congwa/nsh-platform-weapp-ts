// 登记的能力、宿主接口、存储、地址、声音、文件。
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { Capabilities } from '../../src/runtime/services/config.ts'

// 假的微信：记下调用，文件放在内存里 ------------------------------------------

const calls: any[] = []
const files = new Map<string, any>()
const stored = new Map<string, any>()
const players: any[] = []
const real: Record<string, any> = {
  env: { USER_DATA_PATH: 'wxfile://usr' },
  createOffscreenCanvas: () => ({ getContext: () => ({}) }),
  getFileSystemManager: () => ({
    accessSync: (path: string) => { if (![...files.keys()].some((k) => k === path || k.startsWith(`${path}/`))) throw { errMsg: 'accessSync:fail no such file' } },
    mkdirSync: (path: string) => void files.set(`${path}/.`, null),
    rmdirSync: (path: string) => { for (const key of files.keys()) if (key.startsWith(path)) files.delete(key) },
    writeFileSync: (path: string, data: any) => void files.set(path, data),
    readFileSync: (path: string) => files.get(path),
    statSync: (path: string) => ({ isDirectory: () => !files.has(path) }),
    unlinkSync: (path: string) => void files.delete(path),
  }),
  getStorageInfoSync: () => ({ keys: [...stored.keys()] }),
  getStorageSync: (key: string) => stored.get(key) ?? '',
  removeStorageSync: (key: string) => void stored.delete(key),
  setStorageSync(key: string, value: any) {
    if (value.length > 350_000 || stored.size > 7) throw { errMsg: 'setStorageSync:fail exceed max length of 1M' }
    stored.set(key, value)
  },
  login: (o: any) => o.success({ code: 'c' }),
  getUpdateManager: () => 'manager',
  arrayBufferToBase64: (buffer: ArrayBuffer) => Buffer.from(buffer).toString('base64'),
  createSelectorQuery: () => 'query',
  chooseMedia: (o: any) => o.fail({ errMsg: 'chooseMedia:fail cancel' }),
  setClipboardData: (o: any) => o.success({}),
  // `paused` 要等真正开始才变，开始前的 `pause()` 没有作用。
  createInnerAudioContext() {
    const on: any = {}
    const own: any = {
      paused: true, duration: 3, currentTime: 0, sounding: false,
      play: () => setTimeout(() => {
        own.paused = false
        own.sounding = true
        on.Play?.()
      }, 5),
      pause() {
        if (own.paused) return
        own.paused = true
        own.sounding = false
        setTimeout(() => on.Pause?.())
      },
      seek() {}, destroy: () => void (own.sounding = false),
    }
    for (const name of ['Canplay', 'Play', 'Pause', 'Ended', 'Error', 'Waiting']) own[`on${name}`] = (f: any) => (on[name] = f)
    setTimeout(() => on.Canplay?.())
    players.push(own)
    return own
  },
  request(o: any) {
    calls.push(o.url)
    setTimeout(() => o.success({ statusCode: 200, header: {}, data: new ArrayBuffer(0) }))
    return {}
  },
}
;(globalThis as any).wx = new Proxy(real, { get: (own, key: string) => own[key] ?? (() => ({})) })

const { config } = await import('../../src/runtime/services/config.ts')
const access = await import('../../src/runtime/services/access.ts')
const { host } = await import('../../src/runtime/services/host.ts')
const { address } = await import('../../src/runtime/services/device.ts')
const { app } = await import('../../src/runtime/core/env.ts')
const { addLayer, dropLayer, statusBar } = await import('../../src/runtime/services/status-bar.ts')
const { AudioPlayer, Clipboard, MediaSession, Notifications, openUrl, Picker, registerFont, Sound, Storage, UrlScheme } = await import('../../src/runtime/api/index.ts')
const { Application } = await import('../../src/runtime/api/desktop.ts')
const { ImageApi } = await import('../../src/runtime/services/device.ts')
const { stopAudio } = await import('../../src/runtime/services/audio.ts')
const { assets, embeddedSource, extensionOf, imageSource, typeOf } = await import('../../src/runtime/services/assets.ts')
const realm = await import('../../src/runtime/realm/index.ts')
const fs = await import('../../src/runtime/node/fs.ts')
const net = await import('../../src/runtime/node/net.ts')
const websocket = await import('../../src/runtime/node/websocket.ts')
const { exit } = await import('../../src/runtime/node/process.ts')

const wait = (ms = 0) => new Promise((done) => setTimeout(done, ms))
const grant = (capabilities: Capabilities | null) => void (config.capabilities = capabilities)
/** 应该因为没有登记而被拒绝：核对错误的几个字段。没有拒绝的调用可能一直不返回，只等一会。 */
const refused = async (permission: string, resource: string, message: RegExp, run: () => any) =>
  assert.rejects(async () => Promise.race([run(), wait(500)]), (error: any) => {
    assert.deepEqual([error.code, error.permission, error.resource], ['ERR_ACCESS_DENIED', permission, resource])
    assert.match(error.message, message)
    return true
  })
beforeEach(() => {
  grant(null)
  calls.length = players.length = 0
})

// 登记的能力 ------------------------------------------------------------------

test('没有写 capabilities：宿主方法、TCP、文件、退出仍要登记，其余都允许', async () => {
  await refused('host', 'wx.login', /^nsh\/host: `wx\.login` is not granted: add it to capabilities\.host in nsh\.json$/, () => host.call('wx.login'))
  await refused('host', 'share', /not granted/, () => host.post('share', {}))
  await refused('fs', '/data/x', /^filesystem read of `\/data\/x` is not granted by capabilities\.fs\.read$/, () => fs.readFile('/data/x'))
  await refused('network', 'h.com:70', /capabilities\.network\.sockets/, () => net.connect({ host: 'H.com', port: 70 }))
  await refused('process', 'exit', /process\.exit/, () => exit())
  assert.equal(await Clipboard.writeText('x'), 'written')
  assert.deepEqual(await Picker.pickImages({}), [])
  assert.equal((await realm.fetch('https://a.com/')).status, 200)
  Notifications.on('press', () => {})
  MediaSession.playbackState = 'playing'
  new AudioPlayer('https://a.com/a.mp3').dispose()
})

test('宿主方法：精确的名字、结尾的 *；不合法的名字', async () => {
  grant({ host: ['wx.*', 'add'] })
  assert.deepEqual(await host.call('wx.login'), { code: 'c' })
  await refused('host', 'addx', /addx/, () => host.call('addx'))
  await assert.rejects(host.call('add'), { code: 'ERR_NSH_HOST_ERROR' })
  for (const name of ['', 'a b', 'a..b', 'x'.repeat(129)]) await assert.rejects(host.call(name), TypeError)
  grant({ host: ['*'] })
  assert.deepEqual(await host.call('wx.login'), { code: 'c' })
})

test('写了 capabilities：没有登记的开关都拒绝', async () => {
  grant({})
  const add = (name: string) => new RegExp(`not granted: add \`"${name}": true\` to capabilities in nsh\\.json$`)
  for (const run of [() => Clipboard.readText(), () => Clipboard.writeImage()]) await refused('clipboard', '', add('clipboard'), run)
  await refused('picker', '', add('picker'), () => Picker.pickFiles({}))
  await refused('notifications', '', add('notifications'), () => Notifications.permission())
  await refused('notifications', '', add('notifications'), () => Notifications.on('press', () => {}))
  await refused('mediaSession', '', add('mediaSession'), () => (MediaSession.metadata = { title: 'a' }))
  await refused('mediaSession', '', add('mediaSession'), () => MediaSession.setActionHandler('play', null))
  assert.equal(MediaSession.metadata, null)
  await refused('audio', 'a.mp3', add('audio'), () => Sound.load('a.mp3'))
  await refused('audio', 'a.mp3', add('audio'), () => new AudioPlayer('a.mp3'))
  let quit = 0
  real.exitMiniProgram = () => quit++
  Application.quit()
  grant({ application: true })
  Application.quit()
  assert.equal(quit, 1)
})

test('网络：主机、子域、规则；fetch、WebSocket、图片、声音、字体都查', async () => {
  grant({ network: { hosts: ['api.a.com', '*.b.com', 'xn--fiq228c.com'], http: [{ host: 'c.com', methods: ['GET'], schemes: ['https'], port: 8443, paths: ['/a%20b'], pathPrefixes: ['/v1'] }] }, audio: true })
  for (const [url, method, ok] of [
    ['https://API.a.com:81/x', 'POST', true], ['https://a.com/', 'GET', false], ['https://x.b.com/', 'GET', true], ['https://b.com/', 'GET', false], ['https://xb.com/', 'GET', false],
    ['https://api.a.com@evil.com/', 'GET', false], ['https://evil.com\\@api.a.com/', 'GET', false], ['https://中文.com/', 'GET', true],
    ['https://c.com:8443/v1/x?q', 'GET', true], ['https://c.com:8443/v1', 'GET', true], ['https://c.com:8443/v10', 'GET', false], ['https://c.com:8443/v1/../v2', 'GET', false], ['https://c.com:8443/a b', 'GET', true],
    ['https://c.com:8443/v1', 'POST', false], ['http://c.com:8443/v1', 'GET', false], ['https://c.com/v1', 'GET', false], ['asset:/x', 'GET', true], ['ftp://api.a.com/', 'GET', false],
  ] as [string, string, boolean][]) assert.equal(access.allowsUrl(url, method), ok, `${method} ${url}`)
  await refused('network', 'https://evil.io/x', /^Network request failed: fetch POST https:\/\/evil\.io\/x is not granted: add `evil\.io` to capabilities\.network in nsh\.json$/, () => realm.fetch('https://evil.io/x', { method: 'POST' }))
  await assert.rejects(realm.fetch('https://evil.io/'), TypeError)
  assert.deepEqual(calls, [])
  await refused('network', 'https://evil.io/a.png', /^Image\.getSize \/ prefetch of https:\/\/evil\.io/, () => ImageApi.getSize('https://evil.io/a.png'))
  await refused('network', 'https://evil.io/a.mp3', /capabilities\.network/, () => new AudioPlayer('https://evil.io/a.mp3'))
  await refused('network', 'https://evil.io/a.ttf', /not granted/, () => registerFont('https://evil.io/a.ttf'))
  await refused('network', 'wss://evil.io/', /^a WebSocket to `wss:\/\/evil\.io\/` is not granted/, () => websocket.connect('wss://evil.io/'))
  for (const uri of ['asset:/a.png', 'data:image/png,x', 'blob:nsh/1', 'wxfile://tmp/a.png', 'http://tmp/a.png', 'https://api.a.com/a.png', '']) assert.equal(access.mediaDenied('the image', uri), null, uri)
  const heard: any[] = []
  const socket = new realm.WebSocket('wss://evil.io/')
  socket.onerror = (e: any) => heard.push(['error', /not granted/.test(e.message)])
  socket.onclose = (e: any) => heard.push(['close', e.code])
  await wait()
  assert.deepEqual(heard, [['error', true], ['close', 1006]])
  grant({ network: { hosts: ['*'] } })
  assert.equal(access.allowsUrl('https://a%2e.com\\x'), true)
})

test('打开网址：按 scheme 登记；脚本和文件地址从不打开', async () => {
  grant({ openUrl: { schemes: ['tel'] } })
  real.makePhoneCall = (o: any) => o.success({})
  assert.deepEqual(await openUrl('tel:1'), { opened: true })
  await refused('openUrl', 'https://a.com/', /^openUrl: `https:` URLs are not granted: add `"openUrl": true` \(or `https` to `"openUrl": \{ "schemes": \[\.\.\.\] \}`\) to capabilities in nsh\.json$/, () => openUrl('https://a.com/'))
  grant(null)
  for (const url of ['javascript:1', 'file:///a', 'C:/x', 'nothing', 'https://a b']) await assert.rejects(openUrl(url), TypeError, url)
})

test('文件：只在登记的目录里；相对路径从那个目录算起', async () => {
  grant({ fs: { read: ['${dataDir}'], write: ['${dataDir}/sub', '/cache'] } })
  await fs.writeFile('a.txt', '内容')
  assert.ok(files.has('wxfile://usr/nsh-files/data/sub/a.txt'))
  assert.equal(await fs.readFile('/data/sub/a.txt', 'utf8'), '内容')
  assert.equal(await fs.readFile('file:///data/sub/%61.txt', 'utf8'), '内容')
  await fs.writeFile('/cache/b', 'x')
  await refused('fs', '/cache/b', /read/, () => fs.readFile('/cache/b'))
  await refused('fs', '/data/subx', /write/, () => fs.writeFile('/data/subx', ''))
  await refused('fs', '/data/sub/../../x', /write/, () => fs.writeFile('/data/sub/../../x', ''))
})

// 宿主接口、存储、地址 ----------------------------------------------------------

test('没有回调的微信接口直接返回', async () => {
  grant({ host: ['*'] })
  const quick = (name: string, args?: any) => Promise.race([host.call(name, args), wait(20).then(() => '没有回来')])
  assert.equal(await quick('wx.arrayBufferToBase64', Uint8Array.of(1, 2).buffer), 'AQI=')
  assert.equal(await quick('wx.getUpdateManager'), 'manager')
  assert.equal(await quick('wx.createSelectorQuery'), 'query')
  real.createBLEConnection = (o: any) => o.success('连上')
  assert.equal(await quick('wx.createBLEConnection', {}), '连上')
})

test('存储：自己写入不触发 change；写不下时有错误码', async () => {
  let heard = 0
  Storage.on('change', () => heard++)
  await Storage.setItem('k', 'v')
  await Storage.removeItem('k')
  await Storage.clear()
  assert.equal(heard, 0)
  // 微信一个键最多 1 MB：长的值分段存，读回来是一整个。
  const long = '字'.repeat(650_000)
  await Storage.setItem('k', long)
  assert.equal(await Storage.getItem('k'), long)
  assert.deepEqual([await Storage.keys(), stored.size], [['k'], 4])
  // 写不下时报错，原来的值还在，写了一半的不留下。
  await assert.rejects(Storage.setItem('k', '新'.repeat(1_500_000)), { code: 'ERR_NSH_QUOTA_EXCEEDED' })
  assert.equal(await Storage.getItem('k'), long)
  assert.equal(stored.size, 4)
  await Storage.setItem('k', '短')
  assert.deepEqual([await Storage.getItem('k'), stored.size], ['短', 1])
  await Storage.setItem('k', long)
  await Storage.removeItem('k')
  assert.equal(stored.size, 0)
})

test('打开它的地址：没有监听时留着，最多 16 条；接上以后按次序送到', async () => {
  for (let i = 0; i < 18; i++) address.open(`/${i}`)
  const heard: string[] = []
  const off = UrlScheme.on('open', ({ url }: any) => heard.push(url))
  assert.deepEqual(heard, [])
  await wait()
  assert.deepEqual(heard, Array.from({ length: 16 }, (_, i) => `/${i + 2}`))
  address.open('/now')
  assert.equal(heard.at(-1), '/now')
  off()
})

// 声音 ------------------------------------------------------------------------

test('播放器：play() 后马上 pause()，声音不会放出来；再 play() 照常', async () => {
  const player = new AudioPlayer('https://a.com/a.mp3')
  const playing = player.play()
  player.pause()
  await playing
  await wait(30)
  assert.deepEqual([players[0].sounding, player.state], [false, 'paused'])
  await player.play()
  assert.deepEqual([players[0].sounding, player.state], [true, 'playing'])
  player.pause()
  await player.play()
  await wait(30)
  assert.deepEqual([players[0].sounding, player.state], [true, 'playing'])
  player.dispose()
})

test('播放器：应用关掉时停下，再次进入还能用；释放以后不能', async () => {
  const player = new AudioPlayer('https://a.com/a.mp3')
  await player.play()
  stopAudio()
  assert.deepEqual([players[0].sounding, player.state], [false, 'idle'])
  await player.play()
  assert.deepEqual([players.length, players[1].sounding, player.state], [2, true, 'playing'])
  player.dispose()
  await assert.rejects(player.play(), /已经释放/)
})

test('声音的地址：file:、data:、blob:、包里的相对路径', async () => {
  const wav = Buffer.from('RIFF....WAVE')
  const sourceOf = async (src: any) => {
    const sound = await Sound.load(src)
    const { src: path } = players.at(-1)
    const bytes = files.get(path)
    sound.dispose()
    return [path.replace(/\d+(?=\.\w+$)/, 'N'), bytes && Buffer.from(bytes).toString()]
  }
  assert.deepEqual((await sourceOf('file:///data/%E5%BD%95.mp3'))[0], 'wxfile://usr/nsh-files/data/录.mp3')
  assert.deepEqual(await sourceOf(`data:audio/wav;base64,${wav.toString('base64')}`), ['wxfile://usr/nsh-tmp/N.wav', 'RIFF....WAVE'])
  const url = realm.URL.createObjectURL(new realm.Blob([wav]))
  assert.deepEqual(await sourceOf(url), ['wxfile://usr/nsh-tmp/N.wav', 'RIFF....WAVE'])
  realm.URL.revokeObjectURL(url)
  await assert.rejects(Sound.load(url), /作废/)
  config.assets = { 'a.mp3': { path: '/assets/a.mp3' } }
  assert.deepEqual((await sourceOf('a.mp3'))[0], '/assets/a.mp3')
})

test('播放器：blob: 地址作废以后还能播放', async () => {
  const url = realm.URL.createObjectURL(new realm.Blob([Uint8Array.of(1)], { type: 'audio/mpeg' }))
  const player = new AudioPlayer(url)
  realm.URL.revokeObjectURL(url)
  await player.play()
  assert.equal(player.state, 'playing')
  player.dispose()
})

// 视频 ------------------------------------------------------------------------

test('视频：blob: 和 data: 写成临时文件，换地址、去掉时删', async () => {
  const { Node, elements } = await import('../../src/runtime/core/node.ts')
  await import('../../src/runtime/elements/media.ts')
  const kind: any = elements.video
  const node = new Node('video')
  node.mounted = true
  const errors: string[] = []
  node.handlers.set('onError', (e: any) => void errors.push(e.message))
  const shown = (src: string) => {
    node.props.src = src
    const out: any = {}
    kind.describe(node, out, {})
    return out.d.u
  }
  const url = realm.URL.createObjectURL(new realm.Blob([Uint8Array.of(1, 2)], { type: 'video/webm' }))
  const first = shown(url)
  assert.match(first, /nsh-tmp\/\d+\.webm$/)
  realm.URL.revokeObjectURL(url)
  assert.equal(shown(url), first)
  const second = shown('data:video/mp4;base64,AQI=')
  assert.match(second, /\.mp4$/)
  assert.ok(!files.has(first) && files.has(second))
  assert.equal(shown('https://a.b/c.mp4'), 'https://a.b/c.mp4')
  assert.ok(!files.has(second))
  assert.deepEqual([shown(url), shown(url)], ['', ''])
  await wait(5)
  assert.equal(errors.length, 1)
})

// 菜单 ------------------------------------------------------------------------

test('菜单：closeOnSelect 为 false 的项选了以后，用新的内容再打开', async () => {
  const { chooseItem } = await import('../../src/runtime/base/dialogs.ts')
  const lists: string[][] = []
  const answers = [0, 1]
  real.showActionSheet = (o: any) => {
    lists.push(o.itemList)
    const tapIndex = answers.shift()
    setTimeout(() => (tapIndex === undefined ? o.fail({ errMsg: 'showActionSheet:fail cancel' }) : o.success({ tapIndex })))
  }
  let checked = false
  const picked: string[] = []
  const chosen = await chooseItem(() => [{ id: 'grid', label: '网格', checked, closeOnSelect: false }, { id: 'done', label: '完成' }], (id) => {
    picked.push(id)
    if (id === 'grid') checked = !checked
  })
  assert.deepEqual([chosen, picked, lists], [true, ['grid', 'done'], [['网格', '完成'], ['✓ 网格', '完成']]])
  assert.equal(await chooseItem(() => [{ id: 'a', label: 'a' }], () => {}), false)
  delete real.showActionSheet
})

// 图片 ------------------------------------------------------------------------

test('Blob 的地址能给图片用：写成临时文件，作废时删掉；SVG 用 data 地址', () => {
  const url = realm.URL.createObjectURL(new realm.Blob([Uint8Array.of(1, 2)], { type: 'image/jpeg' }))
  const shown = imageSource(url)
  assert.match(shown, /^wxfile:\/\/usr\/nsh-tmp\/\d+\.jpg$/)
  assert.equal(imageSource(url), shown)
  assert.equal(embeddedSource(url), 'data:image/jpeg;base64,AQI=')
  assert.ok(files.has(shown))
  realm.URL.revokeObjectURL(url)
  assert.ok(!files.has(shown))
  assert.equal(imageSource(url), '')
  const svg = realm.URL.createObjectURL(new realm.Blob(['<svg fill="currentColor"/>'], { type: 'image/svg+xml' }))
  assert.equal(Buffer.from(imageSource(svg, { color: 'red' }).split(',')[1], 'base64').toString(), '<svg fill="red"/>')
  assert.equal(assets.show('file:///data/a.png'), 'wxfile://usr/nsh-files/data/a.png')
})

test('状态栏：nsh.json 打底，页面和弹窗逐项叠上去，离开时拿掉', () => {
  app.statusBar = { foreground: 'dark', hidden: false }
  const [page, dialog] = [addLayer(), addLayer()]
  assert.deepEqual(statusBar(), { foreground: 'dark', hidden: false })
  page.value = { foreground: 'light' }
  dialog.value = { animated: true }
  assert.deepEqual(statusBar(), { foreground: 'light', hidden: false, animated: true })
  dropLayer(page)
  assert.equal(statusBar().foreground, 'dark')
  dropLayer(dialog)
  app.statusBar = null
  assert.deepEqual(statusBar(), {})
})

test('nsh/extensions：没有扩展包；参数不对报类型错误，装和卸报平台不支持', async () => {
  const { Extensions } = await import('../../src/runtime/api/extensions.ts')
  assert.deepEqual(Extensions.list(), [])
  assert.equal(Extensions.activate({}), Extensions.activate({}))
  assert.deepEqual(await Extensions.activate({}), [])
  for (const wrong of ['../bad', '', new Uint8Array(0), 3]) await assert.rejects(Extensions.install(wrong), TypeError)
  await assert.rejects(Extensions.uninstall('a/b'), TypeError)
  const none = { code: 'ERR_FEATURE_UNAVAILABLE_ON_PLATFORM' }
  await assert.rejects(Extensions.install('com.example.tools'), none)
  await assert.rejects(Extensions.install(new Uint8Array(3)), none)
  await assert.rejects(Extensions.uninstall('com.example.tools'), none)
})
test('图片和字体：认得 .jfif、.dib 这些别名；字体读不了时说清是哪一个', async () => {
  for (const [name, type] of [['a.JFIF', 'image/jpeg'], ['a.pjpeg', 'image/jpeg'], ['a.pjp', 'image/jpeg'], ['shot.DIB', 'image/bmp'], ['a.svgz', 'image/svg+xml'], ['a.heic', 'image/heic'], ['a.mov', 'application/octet-stream']]) assert.equal(typeOf(name), type)
  assert.deepEqual(['image/jpeg', 'image/bmp', 'image/svg+xml'].map(extensionOf), ['.jpg', '.bmp', '.svg'])
  const loadFontFace = real.loadFontFace
  real.loadFontFace = (o: any) => o.success()
  config.assets = { 'Empty.ttf': { path: '/Empty.ttf' }, 'Broken.ttf': { path: '/Broken.ttf' } } as any
  files.set('/Empty.ttf', new ArrayBuffer(0))
  files.set('/Broken.ttf', new ArrayBuffer(8))
  // 第二次照样报错。
  for (let i = 0; i < 2; i++) {
    await assert.rejects(registerFont('asset:/Empty.ttf'), /registerFont: asset:\/Empty\.ttf.*0 字节/)
    await assert.rejects(registerFont('asset:/Broken.ttf'), /registerFont: asset:\/Broken\.ttf.*不是字体文件/)
  }
  await assert.rejects(registerFont(new Uint8Array()), /0 字节/)
  config.assets = {}
  real.loadFontFace = loadFontFace
})
test('Image.getSize：应用自己写的文件换了内容要重新读，别的地址只读一次', async () => {
  let width = 10
  real.getImageInfo = (o: any) => o.success({ width: width++, height: 5 })
  assert.equal((await ImageApi.getSize('/data/a.png')).width, 10)
  assert.equal((await ImageApi.getSize('/data/a.png')).width, 11)
  assert.equal((await ImageApi.getSize('data:image/png,x')).width, 12)
  assert.equal((await ImageApi.getSize('data:image/png,x')).width, 12)
  delete real.getImageInfo
})
