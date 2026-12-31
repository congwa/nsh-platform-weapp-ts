// `Sound` 和 `AudioPlayer`：微信的 InnerAudioContext。

import { batch } from '../core/reactive.ts'
import { onStop } from '../core/env.ts'
import { readDataUrl } from '../realm/encoding.ts'
import { mediaDenied, need } from './access.ts'
import { assets, temp } from './assets.ts'
import { between } from './check.ts'
import { blobs } from './blobs.ts'

/** 微信同时存在的音频实例有上限，短音效最多同时放这么多个。 */
const MAX_VOICES = 10

const extensionOf = (src: string) => (/\.[a-z0-9]+$/i.exec(src) || ['.mp3'])[0]
/** 只有内容时，按开头的字节认格式。 */
function soundExtension(bytes: Uint8Array) {
  const head = String.fromCharCode(...bytes.subarray(0, 12))
  if (head.startsWith('RIFF')) return '.wav'
  if (head.startsWith('OggS')) return '.ogg'
  if (head.slice(4, 8) === 'ftyp') return '.m4a'
  return bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0 ? '.aac' : '.mp3'
}
/** 没有登记 `audio`，或者没有登记声音所在的主机、目录时抛错。 */
function granted(src: string | Uint8Array) {
  const uri = typeof src === 'string' ? src : ''
  need('audio', uri)
  const error = mediaDenied('the sound', uri)
  if (error) throw Object.assign(error, { message: `\`${uri}\` is not granted by capabilities.${error.permission} in nsh.json` })
}
/** 播放地址。微信只能按路径播放：内容和包内压成 `.br` 的先写成临时文件，`file` 用完要删。 */
function sourceOf(src: string | Uint8Array): { src: string; file?: string } {
  let bytes: Uint8Array
  let extension = ''
  if (typeof src !== 'string') bytes = src
  else if (/^data:/i.test(src)) bytes = readDataUrl(src).bytes
  else if (src.startsWith('blob:')) {
    // 自己留一份：地址作废以后还能播放。
    bytes = blobs.get(src)?.blob._bytes
    if (!bytes) throw new Error(`声音的地址已经作废：${src}`)
  } else {
    // 没有 scheme 的是包里的文件。
    const uri = /^([a-z][a-z\d+.-]*:|\/)/i.test(src) ? src : `asset:/${src}`
    const shown = assets.show(uri)
    if (!shown) throw new Error(`没有声音文件 ${src}`)
    if (!shown.startsWith('data:')) return { src: shown }
    bytes = readDataUrl(shown).bytes
    extension = extensionOf(uri)
  }
  extension ||= soundExtension(bytes)
  const file = temp.write(bytes, extension)
  return { src: file, file }
}

const volumeOf = (v: any) => between('`volume`', v, 0, 1, 1)
const rateOf = (v: any) => between('`rate`', v, 0.5, 2, 1)
function open(src: string, { volume = 1, rate = 1, loop = false }: any = {}) {
  const context = wx.createInnerAudioContext()
  context.src = src
  context.volume = volume
  context.playbackRate = rate
  context.loop = !!loop
  return context
}
const lengthOf = (context: any): number => (context && Number.isFinite(context.duration) && context.duration > 0 ? context.duration : 0)
const messageOf = (error: any, fallback: string) => String(error?.errMsg || error?.message || fallback)

let voices: { owner: Sound; context: any }[] = []
const endVoice = (voice: (typeof voices)[0]) => {
  voices = voices.filter((v) => v !== voice)
  voice.context.destroy()
}

export class Sound {
  static available = () => Promise.resolve(typeof wx.createInnerAudioContext === 'function')
  static load(src: string | Uint8Array): Promise<Sound> {
    return new Promise((resolve, reject) => {
      granted(src)
      const source = sourceOf(src)
      const probe = open(source.src)
      let done = false
      const finish = (run: () => void) => {
        if (done) return
        done = true
        run()
      }
      // 时长在 canplay 之后才有值。
      probe.onCanplay(() => finish(() => setTimeout(() => {
        const sound = new Sound()
        sound.source = source
        sound.duration = lengthOf(probe)
        probe.destroy()
        resolve(sound)
      }, 50)))
      probe.onError((error: any) => finish(() => {
        probe.destroy()
        if (source.file) temp.remove(source.file)
        reject(Object.assign(new Error(messageOf(error, '声音不能解码')), { code: 'decode' }))
      }))
    })
  }
  private source: { src: string; file?: string } | null = null
  duration = 0
  play(options?: any) {
    const settings = { volume: volumeOf(options?.volume), rate: rateOf(options?.rate) }
    if (!this.source) return
    while (voices.length >= MAX_VOICES) endVoice(voices[0])
    const voice = { owner: this as Sound, context: open(this.source.src, settings) }
    voices.push(voice)
    voice.context.onEnded(() => endVoice(voice))
    voice.context.onError(() => endVoice(voice))
    voice.context.play()
  }
  stop() {
    voices.filter((v) => v.owner === this).forEach(endVoice)
  }
  dispose() {
    this.stop()
    if (this.source?.file) temp.remove(this.source.file)
    this.source = null
  }
}

type State = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error'
const players = new Set<AudioPlayer>()

export class AudioPlayer {
  static available = () => Promise.resolve(typeof wx.createInnerAudioContext === 'function')
  state: State = 'idle'
  private src: string
  /** `blob:` 地址的内容：地址作废以后还能播放。 */
  private bytes?: Uint8Array
  private source: { src: string; file?: string } | null = null
  private context: any = null
  private settings: { volume: number; rate: number; loop: boolean }
  private listeners = new Map<string, Set<(e?: any) => void>>()
  private timer: any = null
  private loaded = false
  private buffering = false
  private closed = false
  /** 应用要它放还是停。微信的 `paused` 什么时候变不确定，不看它。 */
  private wanted = false
  private waits: { resolve(): void; reject(error: any): void }[] = []

  constructor(src: string, options: any = {}) {
    this.src = String(src)
    this.settings = { volume: volumeOf(options?.volume), rate: rateOf(options?.rate), loop: !!options?.loop }
    granted(this.src)
    this.bytes = blobs.get(this.src)?.blob._bytes
    players.add(this)
  }
  on(event: string, listener: (e?: any) => void) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event).add(listener)
    return () => void this.listeners.get(event).delete(listener)
  }
  private emit(event: string, payload?: any) {
    batch(() => [...(this.listeners.get(event) || [])].forEach((fn) => fn(payload)))
  }
  private progress() {
    this.emit('progress', { currentTime: this.currentTime, duration: this.duration })
  }
  private buffer(on: boolean) {
    if (this.buffering === on) return
    this.buffering = on
    this.emit('buffer', { buffering: on })
  }
  private quiet() {
    clearInterval(this.timer)
    this.timer = null
  }
  private settle(error?: any) {
    for (const wait of this.waits.splice(0)) error ? wait.reject(error) : wait.resolve()
  }
  private open() {
    if (this.closed) throw new Error('AudioPlayer 已经释放')
    if (this.context) return this.context
    if (this.state === 'idle') this.state = 'loading'
    const context = (this.context = open((this.source ||= sourceOf(this.bytes || this.src)).src, this.settings))
    const live = (f: (e?: any) => void) => (e?: any) => void (this.context === context && f(e))
    context.onCanplay(live(() => {
      this.buffer(false)
      if (this.loaded) return
      this.loaded = true
      setTimeout(live(() => this.emit('load', { duration: this.duration })), 50)
    }))
    context.onPlay(live(() => {
      this.buffer(false)
      // 开始之前应用已经叫停，那次 `pause()` 可能没有生效。
      if (!this.wanted) return context.pause()
      this.quiet()
      this.state = 'playing'
      this.timer = setInterval(() => this.progress(), 250)
      this.settle()
    }))
    context.onWaiting(live(() => this.buffer(true)))
    context.onPause(live(() => {
      this.quiet()
      this.state = 'paused'
      this.progress()
    }))
    context.onEnded(live(() => {
      if (context.loop) return
      this.wanted = false
      this.quiet()
      this.state = 'ended'
      this.progress()
      this.emit('end')
    }))
    context.onError(live((e) => {
      this.wanted = false
      this.quiet()
      this.state = 'error'
      const error = { code: /^https?:/i.test(this.src) ? 'network' : 'decode', message: messageOf(e, '音频出错') }
      this.settle(Object.assign(new Error(error.message), { code: error.code }))
      this.emit('error', error)
    }))
    return context
  }
  play(): Promise<void> {
    if (this.state === 'error') {
      this.context?.destroy()
      this.context = null
      this.loaded = false
      this.state = 'idle'
    }
    return new Promise((resolve, reject) => {
      try {
        const context = this.open()
        this.wanted = true
        if (this.state === 'playing') return resolve()
        if (this.state === 'ended') context.seek(0)
        this.waits.push({ resolve, reject })
        context.play()
      } catch (error) {
        void this.fail(error).then(() => reject(error))
      }
    })
  }
  /** 声音的地址有错，还没到播放就失败。 */
  private async fail(error: any) {
    if (this.closed) return
    this.state = 'error'
    // 等调用它的代码走完，后面才接上的监听也收得到。
    await null
    this.emit('error', { code: error.code || 'failed', message: error.message })
  }
  preload() {
    try {
      this.open()
    } catch (error) {
      void this.fail(error)
    }
  }
  pause() {
    if (!this.wanted) return
    this.wanted = false
    // 马上改状态：接着调用 `play()` 时才会真的再放。
    this.state = 'paused'
    this.quiet()
    this.settle()
    this.context.pause()
  }
  seek(seconds: number) {
    between('`seek` 的秒数', seconds, 0, Number.MAX_VALUE)
    this.open().seek(seconds)
    if (this.state === 'ended') this.state = 'paused'
    this.emit('progress', { currentTime: seconds, duration: this.duration })
  }
  get volume() { return this.settings.volume }
  set volume(value) {
    this.settings.volume = volumeOf(value)
    if (this.context) this.context.volume = this.settings.volume
  }
  get rate() { return this.settings.rate }
  set rate(value) {
    this.settings.rate = rateOf(value)
    if (this.context) this.context.playbackRate = this.settings.rate
  }
  get loop() { return this.settings.loop }
  set loop(value) {
    this.settings.loop = !!value
    if (this.context) this.context.loop = !!value
  }
  get currentTime(): number { return this.context?.currentTime || 0 }
  get duration(): number { return lengthOf(this.context) }
  /** 停下并放掉微信的实例；再 `play()` 时重新打开。 */
  halt(why: string) {
    this.quiet()
    this.settle(new Error(why))
    this.context?.destroy()
    this.context = null
    this.wanted = this.loaded = this.buffering = false
    this.state = 'idle'
  }
  dispose() {
    if (this.closed) return
    this.closed = true
    players.delete(this)
    this.halt('AudioPlayer 已经释放')
    if (this.source?.file) temp.remove(this.source.file)
  }
}

/** 应用关掉时全部停下。模块只执行一次，再次进入还会用到原来的播放器，所以不释放。 */
onStop.push(() => {
  for (const player of players) player.halt('应用已经关掉')
  for (const voice of [...voices]) endVoice(voice)
})
const dispose = (Symbol as any).dispose
if (dispose) for (const type of [Sound, AudioPlayer]) (type.prototype as any)[dispose] = type.prototype.dispose
