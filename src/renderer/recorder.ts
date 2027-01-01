import type { Api } from '../shared/types.ts'

const TYPES: ['mp4' | 'webm', string][] = [
  ['mp4', 'video/mp4;codecs=avc1.640028,mp4a.40.2'],
  ['mp4', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2'],
  ['webm', 'video/webm;codecs=vp8,opus'],
]

/** Ekranı ve çalınan sesi dosyaya yazar. Telefon dönse de video boyu sabit kalır. */
export class Recorder {
  private api: Api
  private source: HTMLCanvasElement
  private canvas = document.createElement('canvas')
  private media: MediaRecorder | null = null
  private timer = 0

  constructor(api: Api, source: HTMLCanvasElement) { this.api = api; this.source = source }

  get active() { return !!this.media }

  draw() {
    if (!this.media) return
    const { canvas: c, source: s } = this
    const ctx = c.getContext('2d', { alpha: false })!
    const k = Math.min(c.width / s.width, c.height / s.height)
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(s, (c.width - s.width * k) / 2, (c.height - s.height * k) / 2, s.width * k, s.height * k)
  }

  async start(audio: MediaStream | null): Promise<boolean> {
    const type = TYPES.find(([, t]) => MediaRecorder.isTypeSupported(t))
    if (this.media || !type || !(await this.api.recordStart(type[0]))) return false
    // Video kodlayıcıları çift sayılı boy ister.
    this.canvas.width = this.source.width & ~1
    this.canvas.height = this.source.height & ~1
    const stream = this.canvas.captureStream()
    for (const t of audio?.getAudioTracks() ?? []) stream.addTrack(t)
    const media = new MediaRecorder(stream, { mimeType: type[1], videoBitsPerSecond: 8_000_000 })
    // Parçalar sırayla yazılmalı; arrayBuffer() asenkron olduğu için zincirliyoruz.
    let chain = Promise.resolve()
    media.ondataavailable = (e) => { chain = chain.then(async () => this.api.recordChunk(new Uint8Array(await e.data.arrayBuffer()))) }
    media.onstop = () => void chain.then(() => this.api.recordStop())
    media.onerror = () => this.stop()
    this.media = media
    media.start(1000)
    this.draw()
    // Hareketsiz ekranda telefon kare yollamaz; süre doğru kalsın diye son kareyi tekrar çiziyoruz.
    this.timer = window.setInterval(() => this.draw(), 200)
    return true
  }

  stop() {
    clearInterval(this.timer)
    const m = this.media
    this.media = null
    if (m && m.state !== 'inactive') m.stop()
  }
}
