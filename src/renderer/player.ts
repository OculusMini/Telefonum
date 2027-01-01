import type { MediaPacket } from '../shared/types.ts'

/** SPS'ten WebCodecs'in istediği "avc1.PPCCLL" adını çıkarır. */
export function avcCodec(config: Uint8Array): string | null {
  for (let i = 0; i + 6 < config.length; i++) {
    if (config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1 && (config[i + 3]! & 0x1f) === 7) {
      return 'avc1.' + [config[i + 4]!, config[i + 5]!, config[i + 6]!].map((b) => b.toString(16).padStart(2, '0')).join('')
    }
  }
  return null
}

export class VideoPlayer {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private onNeedKeyframe: () => void
  onFrame: (() => void) | null = null
  private decoder: VideoDecoder | null = null
  private config: Uint8Array | null = null
  private waitingKey = true
  private lastError = 0
  frames = 0

  constructor(canvas: HTMLCanvasElement, onNeedKeyframe: () => void) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true })!
    this.onNeedKeyframe = onNeedKeyframe
  }

  push(p: MediaPacket) {
    if (p.config) {
      this.config = p.data
      this.open(p.data)
      return
    }
    if (!this.decoder || this.decoder.state !== 'configured') return
    if (this.waitingKey && !p.key) return
    let data = p.data
    if (p.key && this.config) {
      // Annex B akışında çözücü SPS/PPS'i anahtar karenin önünde bekler.
      data = new Uint8Array(this.config.length + p.data.length)
      data.set(this.config)
      data.set(p.data, this.config.length)
    }
    this.waitingKey = false
    this.decoder.decode(new EncodedVideoChunk({ type: p.key ? 'key' : 'delta', timestamp: p.pts, data }))
  }

  private open(config: Uint8Array) {
    this.reset()
    const codec = avcCodec(config)
    if (!codec) return
    this.config = config
    this.decoder = new VideoDecoder({
      output: (frame) => {
        if (this.canvas.width !== frame.displayWidth || this.canvas.height !== frame.displayHeight) {
          this.canvas.width = frame.displayWidth
          this.canvas.height = frame.displayHeight
        }
        this.ctx.drawImage(frame, 0, 0)
        frame.close()
        this.frames++
        this.onFrame?.()
      },
      error: (e) => {
        console.error('Görüntü çözücü:', e)
        // Sürekli hata veren bir akışta sonsuz döngüye girme.
        if (performance.now() - this.lastError > 1000) this.onNeedKeyframe()
        this.lastError = performance.now()
      },
    })
    this.decoder.configure({ codec, optimizeForLatency: true })
  }

  reset() {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    this.decoder = null
    this.config = null
    this.waitingKey = true
  }
}

const TARGET_DELAY = 0.08
const MAX_DELAY = 0.3

export class AudioPlayer {
  private ctx: AudioContext | null = null
  private decoder: AudioDecoder | null = null
  private playAt = 0
  private tap: MediaStreamAudioDestinationNode | null = null
  chunks = 0

  /** Kayıt için çalınan sesin kopyası; ses yoksa null. */
  capture(): MediaStream | null {
    if (!this.ctx) return null
    this.tap ??= this.ctx.createMediaStreamDestination()
    return this.tap.stream
  }

  start(codec: string) {
    this.stop()
    if (codec !== 'opus') return
    const ctx = (this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }))
    this.decoder = new AudioDecoder({
      output: (d) => {
        const buf = ctx.createBuffer(d.numberOfChannels, d.numberOfFrames, d.sampleRate)
        for (let c = 0; c < d.numberOfChannels; c++) d.copyTo(buf.getChannelData(c), { planeIndex: c, format: 'f32-planar' })
        d.close()
        const now = ctx.currentTime
        // Boşluk oluştuysa yeniden tampon biriktir; gecikme büyüdüyse parçayı atla.
        if (this.playAt < now) this.playAt = now + TARGET_DELAY
        if (this.playAt - now > MAX_DELAY) return
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.connect(ctx.destination)
        if (this.tap) src.connect(this.tap)
        src.start(this.playAt)
        this.playAt += buf.duration
        this.chunks++
      },
      error: (e) => { console.error('Ses çözücü:', e); this.stop() },
    })
    this.decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2 })
  }

  push(p: MediaPacket) {
    if (p.config || this.decoder?.state !== 'configured') return
    this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.pts, data: p.data }))
  }

  stop() {
    if (this.decoder && this.decoder.state !== 'closed') this.decoder.close()
    void this.ctx?.close()
    this.decoder = null
    this.ctx = null
    this.tap = null
    this.playAt = 0
  }
}
