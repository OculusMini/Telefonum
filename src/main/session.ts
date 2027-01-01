import type { ChildProcess } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { EventEmitter } from 'node:events'
import net from 'node:net'
import { type ControlMessage, DeviceMessageParser, SCRCPY_VERSION, StreamParser, type StreamEvent, encodeControl } from '../shared/protocol.ts'
import type { Settings } from '../shared/types.ts'
import type { Adb } from './adb.ts'

const REMOTE_SERVER = '/data/local/tmp/telefonum-server.jar'
const PRESETS = {
  akici: { max_size: 1024, video_bit_rate: 3_000_000, max_fps: 60 },
  dengeli: { max_size: 1600, video_bit_rate: 8_000_000, max_fps: 60 },
  net: { max_size: 0, video_bit_rate: 16_000_000, max_fps: 60 },
} as const

/** Ayrı ekran Android 10 ister. */
export const separate = (s: Settings, sdk: number) => s.mode === 'ayri' && sdk >= 29

export function serverArgs(scid: string, s: Settings, sdk: number, noAudio = false): string[] {
  const q = PRESETS[s.quality]
  const args = [
    `scid=${scid}`, 'log_level=info', 'tunnel_forward=true', 'video_codec=h264',
    `max_size=${q.max_size}`, `video_bit_rate=${q.video_bit_rate}`, `max_fps=${q.max_fps}`,
    // keep_active şarjda değilken de uykuyu engeller; stay_awake yalnızca şarjda etkilidir.
    'keep_active=true',
  ]
  if (separate(s, sdk)) {
    // Boş değer: ana ekranın boyu ve yoğunluğu. Telefonun kendi ekranına hiç dokunulmaz.
    args.push('new_display=', 'display_ime_policy=local')
  } else {
    args.push('stay_awake=true')
    // Oturum bitince telefon kilitlensin; yoksa ekranı kendiliğinden yanar.
    if (s.screenOff) args.push('power_off_on_close=true')
  }
  if (noAudio || s.audio === 'kapali' || sdk < 30) args.push('audio=false')
  // audio_dup sesi telefonda da açık tutar; yalnızca Android 13+ destekler.
  else if (s.audio === 'ikisi' && sdk >= 33) args.push('audio_source=playback', 'audio_dup=true')
  return args
}

type Events = {
  video: [StreamEvent]
  audio: [StreamEvent]
  clipboard: [string]
  ack: [number]
  uhidFailed: []
  inputBlocked: []
  end: [Error]
}

export class Session extends EventEmitter<Events> {
  private adb: Adb
  readonly serial: string
  private jar: string
  private proc: ChildProcess | null = null
  private sockets: net.Socket[] = []
  private control: net.Socket | null = null
  private port = 0
  private closed = false
  private started = false
  private log = ''

  constructor(adb: Adb, serial: string, jar: string) {
    super()
    this.adb = adb
    this.serial = serial
    this.jar = jar
  }

  async start(settings: Settings, sdk: number, noAudio = false) {
    try {
      await this.launch(settings, sdk, noAudio)
    } catch (e) {
      this.close()
      throw e
    }
  }

  private async launch(settings: Settings, sdk: number, noAudio: boolean) {
    const scid = randomInt(1, 0x7fffffff).toString(16).padStart(8, '0')
    const args = serverArgs(scid, settings, sdk, noAudio)
    const hasAudio = !args.includes('audio=false')
    await this.adb.run(['-s', this.serial, 'push', this.jar, REMOTE_SERVER], 30000)
    this.port = Number((await this.adb.run(['-s', this.serial, 'forward', 'tcp:0', `localabstract:scrcpy_${scid}`])).trim())
    if (!this.port) throw new Error('adb forward başarısız')

    this.proc = this.adb.spawn(['-s', this.serial, 'shell',
      `CLASSPATH=${REMOTE_SERVER} app_process / com.genymobile.scrcpy.Server ${SCRCPY_VERSION} ${args.join(' ')}`])
    let exited = false
    this.proc.on('error', (e) => { exited = true; this.log += e.message; this.fail('SERVER_CLOSED') })
    this.proc.on('exit', (code) => { exited = true; this.fail(`SERVER_CLOSED sunucu çıktı, kod ${code}`) })
    const onLog = (d: Buffer) => {
      const text = d.toString()
      this.log = (this.log + text).slice(-4000)
      if (/INJECT_EVENTS/.test(text)) this.emit('inputBlocked')
      if (/UHID/i.test(text) && /error|exception|could not|denied/i.test(text)) this.emit('uhidFailed')
    }
    this.proc.stdout!.on('data', onLog)
    this.proc.stderr!.on('data', onLog)

    const video = await this.connectFirst(() => exited || this.closed)
    const audio = hasAudio ? await this.open() : null
    this.control = await this.open()
    this.control.setNoDelay(true)

    let name = Buffer.alloc(0)
    const vp = new StreamParser()
    this.pipe('görüntü', video, (d) => {
      // İlk soketin başında 64 baytlık telefon adı var.
      if (name.length < 64) {
        const need = 64 - name.length
        name = Buffer.concat([name, d.subarray(0, need)])
        d = d.subarray(need)
        if (!d.length) return
      }
      for (const e of vp.push(d)) this.emit('video', e)
    })
    if (audio) {
      const ap = new StreamParser()
      this.pipe('ses', audio, (d) => { for (const e of ap.push(d)) this.emit('audio', e) }, false)
    }
    const dp = new DeviceMessageParser()
    this.pipe('kontrol', this.control, (d) => {
      for (const m of dp.push(d)) m.type === 'clipboard' ? this.emit('clipboard', m.text) : this.emit('ack', m.sequence)
    })
    if (this.closed) throw new Error(`SERVER_CLOSED ${this.log}`)
    this.started = true
  }

  private pipe(label: string, s: net.Socket, onData: (d: Buffer) => void, vital = true) {
    s.on('data', (d: Buffer) => {
      try { onData(d) } catch (e) {
        if (vital) this.fail(`${label}: ${e instanceof Error ? e.message : e}`)
        else s.destroy()
      }
    })
    // Ses koparsa görüntü ve kontrol çalışmaya devam eder.
    if (vital) s.on('close', () => this.failSoon(`SERVER_CLOSED ${label} soketi kapandı`))
    s.resume()
  }

  private open(): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const s = net.connect(this.port, '127.0.0.1')
      s.once('connect', () => { s.pause(); this.sockets.push(s); resolve(s) })
      s.on('error', reject)
    })
  }

  /** adb, telefondaki sunucu henüz hazır değilken de bağlantıyı kabul edip kapatır. Gelen ilk bayt gerçek kanıttır. */
  private async connectFirst(gaveUp: () => boolean): Promise<net.Socket> {
    for (let i = 0; i < 100; i++) {
      if (gaveUp()) throw new Error(`SERVER_CLOSED ${this.log}`)
      const s = await this.open().catch(() => null)
      if (!s) { await new Promise((r) => setTimeout(r, 100)); continue }
      const ok = await new Promise<boolean>((resolve) => {
        const done = (v: boolean) => { s.off('readable', read); s.off('close', closed); s.off('end', closed); clearTimeout(t); resolve(v) }
        const read = () => { if (s.read(1)) done(true) }
        const closed = () => done(false)
        const t = setTimeout(closed, 10000)
        s.on('readable', read); s.once('close', closed); s.once('end', closed)
      })
      if (ok) return s
      s.destroy()
      this.sockets = this.sockets.filter((x) => x !== s)
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('CONNECT_TIMEOUT')
  }

  send(m: ControlMessage) {
    if (this.control?.writable) this.control.write(encodeControl(m))
  }

  /** Soket, sunucunun hata metninden ve çıkışından önce kapanır; asıl nedeni yakalamak için kısa süre bekle. */
  private failSoon(reason: string) {
    if (!this.closed) setTimeout(() => this.fail(reason), 250)
  }

  private fail(reason: string) {
    if (this.closed) return
    this.close()
    // Açılış sırasındaki hatayı start() zaten fırlatır; iki kez bildirme.
    if (this.started) this.emit('end', new Error(`${reason}\n${this.log}`))
  }

  close() {
    if (this.closed) return
    this.closed = true
    for (const s of this.sockets) s.destroy()
    // Soketler kapanınca sunucu telefondaki ayarları geri alıp kendisi çıkar; biraz süre tanıyoruz.
    const p = this.proc
    if (p && p.exitCode === null) setTimeout(() => p.kill(), 1500).unref()
    if (this.port) this.adb.run(['-s', this.serial, 'forward', '--remove', `tcp:${this.port}`]).catch(() => {})
  }
}
