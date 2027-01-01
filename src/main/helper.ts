import { EventEmitter } from 'node:events'
import net from 'node:net'
import { type Adb, AdbError } from './adb.ts'

const PKG = 'com.telefonum.yardimci'
export type PhoneNotification = { anahtar: string; paket: string; uygulama: string; baslik: string; yazi: string }

/** Yardımcıyı kurar ve adb'nin verebildiği izinleri verir. Verilemeyenleri döndürür. */
export async function installHelper(adb: Adb, serial: string, apk: string): Promise<{ wifi: boolean; notifications: boolean; xiaomi: boolean }> {
  const install = () => adb.run(['-s', serial, 'install', '-r', apk], 120000)
  try { await install() } catch (e) {
    // Başka bir anahtarla imzalanmış eski sürüm.
    if (!/UPDATE_INCOMPATIBLE/.test(String(e))) throw e
    await adb.run(['-s', serial, 'uninstall', PKG])
    await install()
  }
  const attempt = async (cmd: string) => {
    try { return !/exception|error/i.test(await adb.shell(serial, `${cmd} 2>&1`)) } catch { return false }
  }
  const wifi = await attempt(`pm grant ${PKG} android.permission.WRITE_SECURE_SETTINGS`)
  const notifications = await attempt(`cmd notification allow_listener ${PKG}/${PKG}.BildirimServisi`)
  await attempt(`dumpsys deviceidle whitelist +${PKG}`)
  // Hiç açılmamış uygulama "açılış tamamlandı" yayınını alamaz.
  await attempt(`am start -n ${PKG}/.AnaEkran`)
  const xiaomi = /xiaomi|redmi|poco/i.test(await adb.shell(serial, 'getprop ro.product.manufacturer').catch(() => ''))
  return { wifi, notifications, xiaomi }
}

const SILENCE_MS = 50_000

/** Ekran oturumundan bağımsız bildirim bağlantısı; pencere gizliyken de yaşar. */
export class HelperLink extends EventEmitter<{ notification: [PhoneNotification] }> {
  private adb: Adb
  private findSerial: () => Promise<string | null>
  private retryMs: number
  private socket: net.Socket | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private running = false

  constructor(adb: Adb, findSerial: () => Promise<string | null>, retryMs = 10_000) {
    super()
    this.adb = adb
    this.findSerial = findSerial
    this.retryMs = retryMs
  }

  start() {
    if (this.running) return
    this.running = true
    void this.loop()
  }

  stop() {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.socket?.destroy()
  }

  private async loop() {
    try { await this.session() } catch { /* telefon uzakta veya yardımcı kurulu değil; sonra yeniden denenir */ }
    if (this.running) this.timer = setTimeout(() => void this.loop(), this.retryMs)
  }

  private async session() {
    const serial = await this.findSerial()
    if (!serial || !this.running) return
    const port = Number((await this.adb.run(['-s', serial, 'forward', 'tcp:0', 'localabstract:telefonum_yardimci'])).trim())
    if (!port) return
    try {
      await new Promise<void>((resolve) => {
        const s = (this.socket = net.connect(port, '127.0.0.1'))
        if (!this.running) s.destroy()
        let buffer = ''
        s.setEncoding('utf8')
        s.setTimeout(SILENCE_MS, () => s.destroy())
        s.on('error', () => {})
        s.on('close', () => resolve())
        s.on('data', (d: string) => {
          buffer += d
          const lines = buffer.split('\n')
          buffer = lines.pop()!.slice(-64_000)
          for (const line of lines) {
            try {
              const n = line && JSON.parse(line)
              if (n && typeof n.paket === 'string') this.emit('notification', n)
            } catch { /* bozuk satır */ }
          }
        })
      })
    } finally {
      this.socket = null
      this.adb.run(['-s', serial, 'forward', '--remove', `tcp:${port}`]).catch(() => {})
    }
  }
}
